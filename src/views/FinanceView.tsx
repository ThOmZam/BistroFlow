import React, { useState, useEffect, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  collection, 
  onSnapshot, 
  query,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  where
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { getCaracasIsoDate } from '../lib/dateUtils';
import { formatTableLabel } from '../lib/tableUtils';
import { inventoryService } from '../services/inventoryService';
import NumericInput from '../components/NumericInput';
import { 
  TrendingUp, 
  TrendingDown, 
  DollarSign, 
  Search, 
  SlidersHorizontal, 
  Calendar, 
  ArrowUpRight, 
  ArrowDownRight,
  ArrowLeft,
  ArrowLeftRight,
  CheckCircle2,
  Filter,
  Tag,
  Briefcase,
  PlusCircle,
  FileText,
  Download,
  FileCode,
  Trash2,
  Edit3,
  Percent,
  Settings2,
  BookOpen,
  Printer,
  ChevronRight,
  Calculator,
  AlertCircle,
  Clock,
  Inbox,
  X,
  User,
  MapPin,
  Phone,
  Info,
  CreditCard,
  Landmark,
  Wallet
} from 'lucide-react';
import { useRestaurantData, DEFAULT_PAYMENT_METHODS } from '../hooks/useRestaurantData';
import { useCurrency } from '../context/CurrencyContext';
import ThermalReceiptTicket from '../components/ThermalReceiptTicket';
import FinanceAccountsSection from '../components/FinanceAccountsSection';
import ERPPageHeader from '../components/ERPPageHeader';
import ERPSubMenuTabs from '../components/ERPSubMenuTabs';
import SeniatFiscalModule from '../components/SeniatFiscalModule';
import CashFlowCalendarModule from '../components/CashFlowCalendarModule';
import {
  AccountTransfer,
  FinanceAccount,
  computeAccountBalances,
  findAccountForEntry,
  getDefaultFinanceAccounts,
  isIgtfEligibleMethod,
  normalizeMethodCode
} from '../lib/financeAccounts';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  BarChart,
  Bar,
  Cell,
  Legend
} from 'recharts';
import SafeChartContainer from '../components/SafeChartContainer';

type FinanceTab = 'overview' | 'ledger' | 'receivables' | 'payable' | 'cashflow' | 'accounts' | 'fiscal' | 'pl';

interface FinanceEntry {
  id?: string;
  type: 'income' | 'expense';
  category: string;
  amount: number;
  description: string;
  timestamp: string;
  isFiscal: boolean;
  fiscalInvoice?: string;
  taxRate?: number;
  taxAmount?: number;
  withholdingRate?: number;
  withholdingAmount?: number;
  paymentMethod: string;
  financeAccountId?: string;
  isAutomatic?: boolean;
  sessionId?: string;
  accountId?: string;
  supplierBillId?: string;
  igtfAmount?: number;
  fiscalControl?: string;
  clientName?: string;
  paymentReference?: string;
  receiptImage?: string;
  clientId?: string;
  waiterName?: string;
  currency?: string;
  amountCOP?: number;
  copRateUsed?: number;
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
  reversedEntryId?: string;
  reversedTransactionId?: string;
  reversedSessionId?: string;
  voidReason?: string;
  isVoided?: boolean;
}

interface SupplierBill {
  id?: string;
  supplierName: string;
  amount: number;
  description: string;
  dueDate: string;
  status: 'pending' | 'paid';
  isFiscal: boolean;
  fiscalInvoice?: string;
  category: string;
  paymentMethod?: string;
  timestamp: string;
  paidAt?: string;
}

export default function FinanceView() {
  const { settings, tables } = useRestaurantData();
  const { 
    activeCurrency, 
    currentRateBs, 
    copRate,
    currencySymbol,
    convert,
    toBolivares,
    toCOP,
    formatPrice,
    formatActive,
    formatBs,
    formatCOP,
    formatWithBs 
  } = useCurrency();
  const exchangeRate = currentRateBs || settings?.exchangeRate || 874.73;

  // Real-time states
  const [sessions, setSessions] = useState<any[]>([]);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [manualEntries, setManualEntries] = useState<FinanceEntry[]>([]);
  const [supplierBills, setSupplierBills] = useState<SupplierBill[]>([]);
  const [clients, setClients] = useState<any[]>([]);
  const [financeAccounts, setFinanceAccounts] = useState<FinanceAccount[]>([]);
  const [accountTransfers, setAccountTransfers] = useState<AccountTransfer[]>([]);
  const hasSeededAccountsRef = useRef(false);
  const [selectedDebtClientId, setSelectedDebtClientId] = useState<string>('');
  const [isLoading, setIsLoading] = useState(true);

  // Detail view state
  const [selectedDetailEntry, setSelectedDetailEntry] = useState<FinanceEntry | null>(null);
  const [currentDetailOrders, setCurrentDetailOrders] = useState<any[]>([]);
  const [seniatSummary, setSeniatSummary] = useState<{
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
  } | null>(null);

  // Exportación Contable state
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [exportPeriod, setExportPeriod] = useState<'current_month' | 'last_month' | 'current_quarter' | 'current_year' | 'custom'>('current_month');
  const [exportStartDate, setExportStartDate] = useState(() => `${getCaracasIsoDate().slice(0, 7)}-01`);
  const [exportEndDate, setExportEndDate] = useState(() => getCaracasIsoDate());
  const [exportModule, setExportModule] = useState<'all' | 'fiscal' | 'payable' | 'pl'>('all');
  const [exportFormat, setExportFormat] = useState<'excel' | 'csv' | 'pdf'>('excel');

  const enabledFinancePaymentMethods = useMemo(() => {
    const raw =
      Array.isArray((settings as any)?.paymentMethodsList) && (settings as any).paymentMethodsList.length > 0
        ? (settings as any).paymentMethodsList
        : DEFAULT_PAYMENT_METHODS;
    return raw.filter((m: any) => m.enabled !== false && normalizeMethodCode(m.id) !== 'credito');
  }, [settings]);

  const getPaymentMethodText = (method: string) => {
    const m = (method || '').toLowerCase();
    const norm = normalizeMethodCode(m);
    if (norm === 'saldo_favor') return 'Saldo a Favor (CRM)';
    if (norm === 'ajuste_inventario') return 'Ajuste de Inventario';
    if (norm === 'cash') return 'Efectivo (Divisas)';
    if (norm === 'efectivo_bs') return 'Efectivo Bolívares';
    if (norm === 'pago_movil') return 'Pago Móvil';
    if (norm === 'zelle') return 'Zelle';
    if (norm === 'punto') return 'Tarjeta de Crédito/Débito';
    if (norm === 'bank_transfer') return 'Transferencia Bancaria';
    if (norm === 'binance') return 'Binance / USDT';
    if (norm === 'pesos_cop') return 'Pesos Colombianos (COP)';
    if (m === 'credito') return 'Crédito de Cliente';
    const custom = enabledFinancePaymentMethods.find((pm: any) => pm.id === method);
    if (custom?.name) return custom.name;
    return method || 'Transferencia / Otro';
  };

  const getPaymentMethodLabel = (method: string) => {
    const m = (method || '').toLowerCase();
    const norm = normalizeMethodCode(m);
    if (norm === 'saldo_favor') return '💰 Saldo a Favor (CRM)';
    if (norm === 'ajuste_inventario') return '📦 Ajuste de Inventario';
    if (norm === 'cash') return `💵 Efectivo (${currencySymbol} ${activeCurrency})`;
    if (norm === 'efectivo_bs') return '💵 Efectivo Bolívares (Bs.)';
    if (norm === 'pago_movil') return '📱 Pago Móvil';
    if (norm === 'zelle') return '📧 Zelle';
    if (norm === 'punto') return '💳 Tarjeta (Punto/Bs)';
    if (norm === 'bank_transfer') return '🏦 Transferencia Bancaria';
    if (norm === 'binance') return '🪙 Binance / USDT';
    if (norm === 'pesos_cop') return '🇨🇴 Pesos (COP)';
    if (m === 'credito') return '👤 Crédito de Cliente';
    const custom = enabledFinancePaymentMethods.find((pm: any) => pm.id === method);
    if (custom?.name) return `💳 ${custom.name}`;
    return '🏦 Transferencia / Otro';
  };

  const handleExportEntryAsTXT = (entry: any, orders: any[]) => {
    const dateStr = new Date(entry.timestamp).toLocaleString();
    const paymentText = getPaymentMethodText(entry.paymentMethod);
    const reference = entry.paymentReference || entry.reference || 'N/A';
    
    let text = `========================================
         DETALLE DE TRANSACCION POS
========================================
Ref ID:      #${entry.id ? entry.id.substring(0, 8) : 'N/A'}
Concepto:    ${entry.description}
Fecha/Hora:  ${dateStr}
Categoría:   ${entry.category}
Método Pago: ${paymentText}
Referencia:  ${reference}
----------------------------------------\n`;

    if (orders && orders.length > 0) {
      text += `Cant. Detalle                Precio    Total
----------------------------------------\n`;
      orders.forEach(o => {
        const qty = o.quantity || 1;
        const price = o.price || 0;
        const total = qty * price;
        const qtyStr = `${qty}x`.padEnd(5);
        const nameStr = (o.itemName || o.menuItem?.name || 'Producto').substring(0, 22).padEnd(22);
        const priceStr = formatPrice(price).padStart(8);
        const totalStr = formatPrice(total).padStart(9);
        text += `${qtyStr}${nameStr}${priceStr} ${totalStr}\n`;
        if (o.note) {
          text += `     * Nota: ${o.note}\n`;
        }
      });
      text += `----------------------------------------\n`;
    }

    text += `MONTO TOTAL:`.padEnd(26) + formatPrice(entry.amount).padStart(14) + `\n`;
    text += `EQUIVALENTE:`.padEnd(20) + formatBs(toBolivares(entry.amount)).padStart(20) + `\n`;

    if (entry.isFiscal) {
      text += `----------------------------------------\n`;
      text += `Factura Fiscal: #${entry.fiscalInvoice || 'N/A'}\n`;
      text += `IVA (${entry.taxRate || 16}%): ${formatPrice(entry.taxAmount || 0)}\n`;
    }

    text += `========================================
       ¡Gracias por su preferencia!
========================================\n`;

    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Transaccion_${entry.id ? entry.id.substring(0, 8) : 'N/A'}.txt`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handlePrintEntry = (entry: any, orders: any[]) => {
    const esc = (v: unknown) =>
      String(v ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

    const dateStr = new Date(entry.timestamp).toLocaleString();
    const paymentText = getPaymentMethodText(entry.paymentMethod);
    const reference = entry.paymentReference || entry.reference || 'N/A';
    const restTitle = settings?.restaurantName || 'COMPROBANTE';
    
    let ordersHtml = '';
    if (orders && orders.length > 0) {
      ordersHtml = `
        <hr style="border: none; border-top: 1px dashed #000; margin: 10px 0;" />
        <table style="width: 100%; border-collapse: collapse; font-size: 11px;">
          <thead>
            <tr>
              <th align="left">Cant.</th>
              <th align="left">Producto</th>
              <th align="right">P.Unit</th>
              <th align="right">Total</th>
            </tr>
          </thead>
          <tbody>
            ${orders.map(o => `
              <tr>
                <td>${Number(o.quantity || 1)}x</td>
                <td>${esc(o.itemName || o.menuItem?.name || 'Producto')}</td>
                <td align="right">${esc(formatPrice(Number(o.price || 0)))}</td>
                <td align="right">${esc(formatPrice((o.price || 0) * (o.quantity || 1)))}</td>
              </tr>
              ${o.note ? `<tr><td colspan="4" style="font-style: italic; font-size: 9px; padding-left: 10px;">* Nota: ${esc(o.note)}</td></tr>` : ''}
            `).join('')}
          </tbody>
        </table>
      `;
    }

    const printWindow = window.open('', '_blank');
    if (printWindow) {
      printWindow.document.write(`
        <html>
          <head>
            <title>Imprimir Transacción</title>
            <style>
              body { font-family: 'Courier New', Courier, monospace; width: 80mm; margin: 0 auto; padding: 10px; color: #000; }
              h2, h3 { text-align: center; margin: 5px 0; }
              hr { border: none; border-top: 1px dashed #000; }
              table { width: 100%; border-collapse: collapse; font-size: 12px; }
              .center { text-align: center; }
              .bold { font-weight: bold; }
              .text-xs { font-size: 12px; }
              .flex-row { display: flex; justify-content: space-between; }
              @media print {
                body { width: 100%; margin: 0; }
              }
            </style>
          </head>
          <body onload="window.print(); window.close();">
            <div class="text-xs">
              <h2 class="center">${esc(restTitle)}</h2>
              <h3 class="center">${entry.isAutomatic ? 'TICKET DE CONSUMO POS' : 'COMPROBANTE DE TRANSACCION'}</h3>
              <hr />
              <p><strong>Ref ID:</strong> #${esc(entry.id ? entry.id.substring(0, 8) : 'N/A')}</p>
              <p><strong>Concepto:</strong> ${esc(entry.description)}</p>
              <p><strong>Fecha:</strong> ${esc(dateStr)}</p>
              <p><strong>Categoría:</strong> ${esc(entry.category)}</p>
              <p><strong>Método:</strong> ${esc(paymentText)}</p>
              <p><strong>Referencia:</strong> ${esc(reference)}</p>
              ${ordersHtml}
              <hr />
              <div class="flex-row" style="margin: 5px 0;">
                <span class="bold">TOTAL:</span>
                <span class="bold">${esc(formatPrice(entry.amount))}</span>
              </div>
              <div class="flex-row" style="margin: 5px 0;">
                <span class="bold">EQUIVALENTE:</span>
                <span class="bold">${esc(formatBs(toBolivares(entry.amount)))}</span>
              </div>
              ${entry.isFiscal ? `
                <hr />
                <p><strong>Factura Fiscal SENIAT:</strong> #${esc(entry.fiscalInvoice || 'N/A')}</p>
                <p><strong>IVA Aplicado (${Number(entry.taxRate || 16)}%):</strong> ${esc(formatPrice(entry.taxAmount || 0))}</p>
              ` : ''}
              <hr />
              <p class="center bold">¡Gracias por su preferencia!</p>
            </div>
          </body>
        </html>
      `);
      printWindow.document.close();
    }
  };

  // View state
  const [activeTab, setActiveTab] = useState<FinanceTab>('overview');

  // Listen for global search tab switching
  useEffect(() => {
    const handleSetFinanceTab = (e: any) => {
      if (e.detail) {
        setActiveTab(e.detail as FinanceTab);
      }
    };
    window.addEventListener('set_finance_tab', handleSetFinanceTab);
    return () => window.removeEventListener('set_finance_tab', handleSetFinanceTab);
  }, []);
  
  // SENIAT FILE EXPORT HANDLERS (TXT & XML)
  const handleExportSeniatTxt = () => {
    const fiscalEntries = allEntries.filter(e => e.isFiscal);
    if (fiscalEntries.length === 0) {
      showFinanceToast('No hay facturas fiscales registradas para exportar.', 'error');
      return;
    }

    const restName = settings?.restaurantName || 'BISTROFLOW';
    const rif = settings?.pagoMovilId || 'J-123456789';
    
    let txtContent = `OPERACIONES FISCALES SENIAT - LIBRO DE VENTAS Y COMPRAS FISCALES\r\n`;
    txtContent += `EMPRESA: ${restName} | RIF: ${rif} | FECHA EXPORTACION: ${new Date().toLocaleDateString()}\r\n`;
    txtContent += `----------------------------------------------------------------------------------------------------\r\n`;
    txtContent += `RIF|FECHA|NRO_FACTURA|NRO_CONTROL|TIPO_OPERACION|BASE_IMPONIBLE_VES|ALICUOTA_IVA|IVA_VES|IGTF_VES|TOTAL_VES\r\n`;

    fiscalEntries.forEach((entry, idx) => {
      const isIncome = entry.type === 'income';
      const typeOp = isIncome ? 'VENTA' : 'COMPRA';
      const dateStr = entry.timestamp ? new Date(entry.timestamp).toLocaleDateString('es-VE') : new Date().toLocaleDateString('es-VE');
      const invoiceNum = entry.fiscalInvoice || `FACT-${idx + 1001}`;
      const controlNum = entry.fiscalControl || `00-${idx + 5001}`;
      const rate = entry.taxRate || 16;
      
      const totalUSD = entry.amount || 0;
      const totalVES = totalUSD * exchangeRate;
      const baseVES = isIncome ? totalVES * (100 / (100 + rate)) : totalVES;
      const ivaVES = totalVES - baseVES;
      const igtfVES = entry.igtfAmount ? entry.igtfAmount * exchangeRate : 0;

      txtContent += `${rif}|${dateStr}|${invoiceNum}|${controlNum}|${typeOp}|${baseVES.toFixed(2)}|${rate}%|${ivaVES.toFixed(2)}|${igtfVES.toFixed(2)}|${totalVES.toFixed(2)}\r\n`;
    });

    const blob = new Blob([txtContent], { type: 'text/plain;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `LIBRO_SENIAT_${getCaracasIsoDate()}.txt`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleExportSeniatXml = () => {
    const fiscalEntries = allEntries.filter(e => e.isFiscal);
    if (fiscalEntries.length === 0) {
      showFinanceToast('No hay facturas fiscales registradas para exportar.', 'error');
      return;
    }

    const restName = settings?.restaurantName || 'BISTROFLOW';
    const rif = settings?.pagoMovilId || 'J-123456789';

    let xmlContent = `<?xml version="1.0" encoding="UTF-8"?>\n`;
    xmlContent += `<LibroVentasComprasSeniat Periodo="${getCaracasIsoDate().slice(0, 7)}" RifEmpresa="${rif}" NombreEmpresa="${restName}">\n`;

    fiscalEntries.forEach((entry, idx) => {
      const isIncome = entry.type === 'income';
      const dateStr = entry.timestamp ? getCaracasIsoDate(entry.timestamp) : getCaracasIsoDate();
      const invoiceNum = entry.fiscalInvoice || `FACT-${idx + 1001}`;
      const controlNum = entry.fiscalControl || `00-${idx + 5001}`;
      const rate = entry.taxRate || 16;
      
      const totalUSD = entry.amount || 0;
      const totalVES = totalUSD * exchangeRate;
      const baseVES = isIncome ? totalVES * (100 / (100 + rate)) : totalVES;
      const ivaVES = totalVES - baseVES;

      xmlContent += `  <Factura Tipo="${isIncome ? 'VENTA' : 'COMPRA'}">\n`;
      xmlContent += `    <Fecha>${dateStr}</Fecha>\n`;
      xmlContent += `    <NumeroFactura>${invoiceNum}</NumeroFactura>\n`;
      xmlContent += `    <NumeroControl>${controlNum}</NumeroControl>\n`;
      xmlContent += `    <BaseImponibleVes>${baseVES.toFixed(2)}</BaseImponibleVes>\n`;
      xmlContent += `    <AlicuotaIva>${rate}</AlicuotaIva>\n`;
      xmlContent += `    <MontoIvaVes>${ivaVES.toFixed(2)}</MontoIvaVes>\n`;
      xmlContent += `    <MontoTotalVes>${totalVES.toFixed(2)}</MontoTotalVes>\n`;
      xmlContent += `  </Factura>\n`;
    });

    xmlContent += `</LibroVentasComprasSeniat>`;

    const blob = new Blob([xmlContent], { type: 'text/xml;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `LIBRO_SENIAT_${getCaracasIsoDate()}.xml`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Modals state
  const [isAddingEntry, setIsAddingEntry] = useState(false);
  const [editingEntry, setEditingEntry] = useState<FinanceEntry | null>(null);
  const [isAddingBill, setIsAddingBill] = useState(false);

  // Bill payment quick state
  const [payingBillId, setPayingBillId] = useState<string | null>(null);
  const [payBillMethod, setPayBillMethod] = useState<string>('cash');

  // In-app toast, confirm modal, and Nota de Crédito voiding modal
  const [financeToast, setFinanceToast] = useState<{ msg: string; type: 'success' | 'error' | 'info' } | null>(null);
  const [financeConfirm, setFinanceConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    tone?: 'danger' | 'warning';
    onConfirm: () => Promise<void> | void;
  } | null>(null);
  const [isConfirmBusy, setIsConfirmBusy] = useState(false);
  const [voidingInvoiceModal, setVoidingInvoiceModal] = useState<{
    entry: FinanceEntry;
    reason: string;
    isSubmitting: boolean;
  } | null>(null);

  const showFinanceToast = (msg: string, type: 'success' | 'error' | 'info' = 'success') => {
    setFinanceToast({ msg, type });
    setTimeout(() => setFinanceToast(prev => (prev?.msg === msg ? null : prev)), 4500);
  };

  // Form states (Create / Edit)
  const [formData, setFormData] = useState<Omit<FinanceEntry, 'id'>>({
    type: 'expense',
    category: 'Insumos',
    amount: 0,
    description: '',
    timestamp: new Date().toISOString().substring(0, 16),
    isFiscal: false,
    fiscalInvoice: '',
    taxRate: 16,
    taxAmount: 0,
    withholdingRate: 0,
    withholdingAmount: 0,
    paymentMethod: 'cash',
    financeAccountId: ''
  });

  // Bill creation form state
  const [billFormData, setBillFormData] = useState<Omit<SupplierBill, 'id' | 'status' | 'timestamp'>>({
    supplierName: '',
    amount: 0,
    description: '',
    dueDate: getCaracasIsoDate(Date.now() + 15 * 24 * 60 * 60 * 1000), // 15 days default due date
    isFiscal: false,
    fiscalInvoice: '',
    category: 'Insumos',
    paymentMethod: 'cash'
  });

  // Filters state
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedMethod, setSelectedMethod] = useState('all');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedType, setSelectedType] = useState('all'); // 'all', 'income', 'expense'
  const [selectedFiscalFilter, setSelectedFiscalFilter] = useState('all'); // 'all', 'fiscal', 'non-fiscal'
  const [dateRange, setDateRange] = useState({
    start: '',
    end: ''
  });

  // Food cost simulation coefficient (if no raw material expenses are loaded)
  const [foodCostPercent, setFoodCostPercent] = useState<number>(35);

  // Listeners
  useEffect(() => {
    // 1. Listen to sessions
    const unsubSessions = onSnapshot(query(collection(db, 'sessions')), (snap) => {
      setSessions(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    });

    // 2. Listen to transactions (completed table/delivery payments)
    const unsubTrans = onSnapshot(query(collection(db, 'transactions')), (snap) => {
      setTransactions(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    });

    // 3. Listen to finance_entries (manual ledger additions)
    const unsubManual = onSnapshot(query(collection(db, 'finance_entries')), (snap) => {
      const entries = snap.docs.map(d => ({ id: d.id, ...d.data() } as FinanceEntry));
      // Sort newest first
      entries.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
      setManualEntries(entries);
      setIsLoading(false);
    }, (err) => {
      console.error('Error loading manual finance entries:', err);
      setIsLoading(false);
    });

    // 4. Listen to supplier bills (accounts payable)
    const unsubBills = onSnapshot(query(collection(db, 'supplier_bills')), (snap) => {
      const bills = snap.docs.map(d => ({ id: d.id, ...d.data() } as SupplierBill));
      // Sort: pending first, then by due date
      bills.sort((a, b) => {
        if (a.status === 'pending' && b.status === 'paid') return -1;
        if (a.status === 'paid' && b.status === 'pending') return 1;
        return new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime();
      });
      setSupplierBills(bills);
    }, (err) => {
      console.error('Error loading supplier bills:', err);
    });

    // 5. Listen to clients (CRM)
    const unsubClients = onSnapshot(query(collection(db, 'clients')), (snap) => {
      setClients(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    }, (err) => {
      console.error('Error loading clients in Finance:', err);
    });

    // 6. Listen to real treasury accounts (finance_accounts)
    const unsubAccounts = onSnapshot(query(collection(db, 'finance_accounts')), async (snap) => {
      if (snap.empty && !hasSeededAccountsRef.current) {
        hasSeededAccountsRef.current = true;
        try {
          const defaults = getDefaultFinanceAccounts(settings);
          for (const acc of defaults) {
            await addDoc(collection(db, 'finance_accounts'), acc);
          }
        } catch (seedErr) {
          console.error('Error seeding default finance accounts:', seedErr);
        }
        return;
      }
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as FinanceAccount));
      list.sort((a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime());
      setFinanceAccounts(list);
    }, (err) => {
      console.error('Error loading finance accounts:', err);
    });

    // 7. Listen to internal account transfers (account_transfers)
    const unsubTransfers = onSnapshot(query(collection(db, 'account_transfers')), (snap) => {
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as AccountTransfer));
      list.sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime());
      setAccountTransfers(list);
    }, (err) => {
      console.error('Error loading account transfers:', err);
    });

    return () => {
      unsubSessions();
      unsubTrans();
      unsubManual();
      unsubBills();
      unsubClients();
      unsubAccounts();
      unsubTransfers();
    };
  }, []);

  const voidedTxIds = useMemo(() => {
    const set = new Set<string>();
    transactions.forEach(t => {
      if (t.voided && t.id) set.add(t.id);
    });
    manualEntries.forEach(e => {
      if (e.reversedTransactionId) set.add(e.reversedTransactionId);
      if (e.reversedEntryId && e.reversedEntryId.startsWith('sale-')) {
        set.add(e.reversedEntryId.replace(/^sale-/, ''));
      }
    });
    return set;
  }, [transactions, manualEntries]);

  // Compute automated incomes from cash desk (Caja sales)
  const salesIncomes = useMemo(() => {
    // Each transaction in 'transactions' is an approved payment!
    return transactions
      .filter(t => t.method !== 'credito')
      .map((t): FinanceEntry => {
      // Find session to get customer name / table
      const session = sessions.find(s => s.id === t.sessionId);
      
      let originName = 'Venta Caja';
      if (session) {
        if (session.type === 'delivery') {
          originName = `Delivery: ${session.customerName || 'Cliente'}`;
        } else {
          const table = (tables || []).find(tb => tb.id === session.tableId);
          const tableLabel = table ? formatTableLabel(table.number) : formatTableLabel(session.tableId);
          const clientName = session.customerName ? ` (${session.customerName})` : '';
          originName = `${tableLabel}${clientName}`;
        }
      }

      const sessionPayment = session?.payment || {};

      // Standardize as a FinanceEntry
      const isAbonoRedemption = normalizeMethodCode(t.method) === 'saldo_favor';
      const isVoided = Boolean(t.voided || (t.id && voidedTxIds.has(t.id)));
      return {
        id: `sale-${t.id}`,
        sessionId: t.sessionId,
        accountId: t.accountId || 'default',
        financeAccountId: t.receivedFinanceAccountId || t.financeAccountId || sessionPayment.receivedFinanceAccountId || undefined,
        type: 'income' as const,
        category: 'Ventas de Restaurante',
        amount: Number(t.amount || 0),
        description: isAbonoRedemption
          ? `Consumo cubierto con Saldo a Favor CRM - ${originName}`
          : `Venta facturada - ${originName}`,
        timestamp: t.timestamp || new Date().toISOString(),
        isFiscal: true, // sales are fiscal transactions by default in POS
        fiscalInvoice: t.fiscalInvoice || `F-${t.id?.substring(0, 6).toUpperCase() || 'POS'}`,
        taxRate: 16, // 16% VAT is standard
        taxAmount: Number(t.amount || 0) * (16 / 116), // VAT included in total amount
        ...(t.igtfAmount !== undefined || sessionPayment.igtfAmount !== undefined
          ? { igtfAmount: Number(t.igtfAmount ?? sessionPayment.igtfAmount ?? 0) }
          : {}),
        paymentMethod: t.method || 'cash',
        paymentReference: t.reference || sessionPayment.reference || session?.pendingPayment?.reference || null,
        receiptImage: t.receiptImage || sessionPayment.receiptImage || session?.pendingPayment?.receiptImage || null,
        clientId: t.clientId || sessionPayment.creditClient?.clientId || session?.pendingPayment?.creditClient?.clientId || session?.pendingPayment?.client?.clientId || null,
        clientName: t.clientName || sessionPayment.creditClient?.nombre || session?.pendingPayment?.creditClient?.nombre || session?.pendingPayment?.client?.nombre || null,
        waiterName: session?.waiterName || null,
        currency: t.currency || sessionPayment.currency || session?.pendingPayment?.currency || undefined,
        amountCOP: t.amountCOP ?? sessionPayment.amountCOP ?? session?.pendingPayment?.amountCOP ?? undefined,
        copRateUsed: t.copRateUsed ?? sessionPayment.copRateUsed ?? session?.pendingPayment?.copRateUsed ?? undefined,
        isAutomatic: true,
        isVoided
      };
    });
  }, [transactions, sessions, tables, voidedTxIds]);

  // Combine automatic sales incomes with manual entries
  const allEntries = useMemo(() => {
    const combined = [...salesIncomes, ...manualEntries];
    // Sort chronologically newest first
    return combined.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }, [salesIncomes, manualEntries]);

  // Compute real-time balances per treasury account (initial + sales/entries + internal transfers)
  const treasurySummary = useMemo(() => {
    return computeAccountBalances(financeAccounts, allEntries, accountTransfers);
  }, [financeAccounts, allEntries, accountTransfers]);

  // Build fast lookup to recognize expense reversals (e.g. cancelled wastes) retroactively & for new entries
  const entriesById = useMemo(() => {
    const map = new Map<string, FinanceEntry>();
    allEntries.forEach(e => {
      if (e.id) map.set(e.id, e);
    });
    return map;
  }, [allEntries]);

  const isExpenseReversalEntry = (entry: FinanceEntry): boolean => {
    const flagReversal = Boolean((entry as any).isExpenseReversal || (entry as any).isWasteReversal);
    const methodNorm = normalizeMethodCode(entry.paymentMethod || '');
    const desc = entry.description || '';
    if (entry.type === 'expense') {
      // Defensive: if a waste/expense reversal was persisted as type 'expense', treat as reversal instead of adding to expenses
      if (flagReversal && (methodNorm === 'ajuste_inventario' || /reverso|anulaci[oó]n/i.test(desc))) {
        return true;
      }
      return false;
    }
    if (entry.type !== 'income') return false;
    if (flagReversal) return true;
    if (entry.reversedEntryId) {
      const orig = entriesById.get(entry.reversedEntryId);
      if (orig && orig.type === 'expense') return true;
    }
    if (methodNorm === 'ajuste_inventario' && /reverso|anulaci[oó]n/i.test(desc)) {
      return true;
    }
    if (entry.category === 'Anulación / Reverso' && /merma/i.test(desc)) {
      return true;
    }
    return false;
  };

  const getReversedExpenseCategory = (entry: FinanceEntry): string => {
    const explicit = (entry as any).reversedCategory;
    if (explicit) return explicit;
    if (entry.reversedEntryId) {
      const orig = entriesById.get(entry.reversedEntryId);
      if (orig?.category) return orig.category;
    }
    if (/merma/i.test(entry.description || '')) return 'Mermas y Desperdicios';
    return 'Anulación / Reverso';
  };

  // Calculate stats based on ALL entries
  const stats = useMemo(() => {
    let totalIncomes = 0;
    let totalExpenses = 0;
    
    // Taxes accumulation
    let totalIvaDebito = 0; // VAT collected (from sales/income)
    let totalIvaCredito = 0; // VAT paid (from expenses)
    let totalIgtfCollected = 0; // 3% for foreign cash USD/EUR
    let totalWithholdings = 0; // ISLR withheld

    const calcEntryIgtf = (entry: FinanceEntry): number => {
      if (entry.igtfAmount !== undefined && entry.igtfAmount !== null) {
        return Math.max(0, Number(entry.igtfAmount));
      }
      const isForeignIgtf = isIgtfEligibleMethod(entry.paymentMethod, entry.currency);
      return isForeignIgtf && entry.amount > 0 ? entry.amount * 0.03 : 0;
    };

    allEntries.forEach(entry => {
      const amountVal = Number(entry.amount) || 0;
      const isSalesReversal = Boolean(
        entry.reversedTransactionId || (entry.reversedEntryId && entry.reversedEntryId.startsWith('sale-'))
      );

      // Reversal of a previously recorded expense (e.g. cancelled waste): deduct from expenses, NOT income/IGTF
      if (isExpenseReversalEntry(entry)) {
        const revAmt = Math.abs(amountVal);
        totalExpenses -= revAmt;
        if (entry.isFiscal) {
          const rate = entry.taxRate || 16;
          totalIvaCredito -= revAmt * (rate / (100 + rate));
        }
        if (entry.withholdingAmount) {
          totalWithholdings -= Math.abs(Number(entry.withholdingAmount) || 0);
        }
        return;
      }

      if (entry.type === 'income') {
        // Customer advance deposits ('Abono / Saldo a Favor Cliente') sit in Bancos y Cuentas as cash
        // and as creditBalance liability in CRM; operational revenue is recognized when consumed (saldo_favor).
        if (entry.category === 'Abono / Saldo a Favor Cliente') {
          return;
        }
        totalIncomes += amountVal;
        if (entry.isFiscal) {
          // Assume 16% is inside the amount
          const rate = entry.taxRate || 16;
          totalIvaDebito += amountVal * (rate / (100 + rate));
          totalIgtfCollected += calcEntryIgtf(entry);
        }
      } else if (isSalesReversal) {
        // Nota de Crédito / Reverso de Venta: descuenta ingresos, IVA Débito e IGTF sin inflar compras/IVA Crédito
        totalIncomes -= Math.abs(amountVal);
        if (entry.isFiscal) {
          const rate = entry.taxRate || 16;
          totalIvaDebito -= Math.abs(amountVal) * (rate / (100 + rate));
          totalIgtfCollected -= calcEntryIgtf(entry);
        }
      } else {
        totalExpenses += amountVal;
        if (entry.isFiscal) {
          const rate = entry.taxRate || 16;
          totalIvaCredito += amountVal * (rate / (100 + rate));
        }
        if (entry.withholdingAmount) {
          totalWithholdings += Number(entry.withholdingAmount) || 0;
        }
      }
    });

    // Include pending fiscal supplierBills in IVA Crédito so Resumen matches SeniatFiscalModule
    const recordedBillIds = new Set(
      allEntries.filter(e => e.type === 'expense' && (e as any).supplierBillId).map(e => (e as any).supplierBillId)
    );
    (supplierBills || [])
      .filter(b => b && b.isFiscal && b.status === 'pending' && Number(b.amount || 0) > 0 && !(b.id && recordedBillIds.has(b.id)))
      .forEach(b => {
        const rate = Number((b as any).taxRate ?? 16);
        if (rate > 0) {
          totalIvaCredito += Number(b.amount || 0) * (rate / (100 + rate));
        }
      });

    totalIncomes = Math.max(0, totalIncomes);
    totalExpenses = Math.max(0, totalExpenses);
    totalIvaDebito = Math.max(0, totalIvaDebito);
    totalIvaCredito = Math.max(0, totalIvaCredito);
    totalIgtfCollected = Math.max(0, totalIgtfCollected);
    totalWithholdings = Math.max(0, totalWithholdings);

    // If there are no raw material entries logged, simulate food cost
    // to give a realistic baseline
    const rawMaterialExpenseCount = manualEntries.filter(e => e.type === 'expense' && e.category === 'Insumos').length;
    let simulatedFoodCost = 0;
    if (rawMaterialExpenseCount === 0) {
      simulatedFoodCost = totalIncomes * (foodCostPercent / 100);
      totalExpenses += simulatedFoodCost;
    }

    const netProfit = totalIncomes - totalExpenses;
    const netMargin = totalIncomes > 0 ? (netProfit / totalIncomes) * 100 : 0;
    const ivaToPay = Math.max(0, totalIvaDebito - totalIvaCredito);

    const totalPendingPayable = supplierBills
      .filter(b => b.status === 'pending')
      .reduce((sum, b) => sum + b.amount, 0);

    return {
      totalIncomes,
      totalExpenses,
      simulatedFoodCost,
      netProfit,
      netMargin,
      totalIvaDebito,
      totalIvaCredito,
      ivaToPay,
      totalIgtfCollected,
      totalWithholdings,
      totalPendingPayable
    };
  }, [allEntries, manualEntries, foodCostPercent, supplierBills, entriesById]);

  // Current Caracas calendar-month tax summary so Resumen & Utilidades matches SENIAT / Forma 30 / Calendario
  // even before the user visits the fiscal tab.
  const currentMonthTaxStats = useMemo(() => {
    const currentYM = getCaracasIsoDate().slice(0, 7);
    let ivaDebitoUSD = 0;
    let ivaCreditoUSD = 0;
    let igtfUSD = 0;
    let retencionesUSD = 0;

    const calcIgtf = (entry: FinanceEntry): number => {
      if (entry.igtfAmount !== undefined && entry.igtfAmount !== null) {
        return Math.max(0, Number(entry.igtfAmount));
      }
      return isIgtfEligibleMethod(entry.paymentMethod, entry.currency) && entry.amount > 0
        ? entry.amount * 0.03
        : 0;
    };

    const recordedBillIds = new Set(
      allEntries
        .filter(e => e.type === 'expense' && (e as any).supplierBillId)
        .map(e => (e as any).supplierBillId)
    );

    allEntries.forEach(entry => {
      const entryYM = entry.timestamp ? getCaracasIsoDate(entry.timestamp).slice(0, 7) : currentYM;
      if (entryYM !== currentYM) return;

      const isSalesReversal = Boolean(
        entry.reversedTransactionId || (entry.reversedEntryId && entry.reversedEntryId.startsWith('sale-'))
      );

      if (isExpenseReversalEntry(entry)) {
        const revAmt = Math.abs(Number(entry.amount) || 0);
        if (entry.isFiscal) {
          const rate = entry.taxRate || 16;
          ivaCreditoUSD -= revAmt * (rate / (100 + rate));
        }
        if (entry.withholdingAmount) retencionesUSD -= Math.abs(Number(entry.withholdingAmount) || 0);
        return;
      }

      if (entry.type === 'income') {
        if (entry.category === 'Abono / Saldo a Favor Cliente') return;
        if (entry.isFiscal) {
          const rate = entry.taxRate || 16;
          ivaDebitoUSD += entry.amount * (rate / (100 + rate));
          igtfUSD += calcIgtf(entry);
        }
      } else if (isSalesReversal) {
        if (entry.isFiscal) {
          const rate = entry.taxRate || 16;
          ivaDebitoUSD -= entry.amount * (rate / (100 + rate));
          igtfUSD -= calcIgtf(entry);
        }
      } else {
        if (entry.isFiscal) {
          const rate = entry.taxRate || 16;
          ivaCreditoUSD += entry.amount * (rate / (100 + rate));
        }
        if (entry.withholdingAmount) retencionesUSD += entry.withholdingAmount;
      }
    });

    (supplierBills || [])
      .filter(b => {
        if (!b || !b.isFiscal || b.status !== 'pending' || Number(b.amount || 0) <= 0) return false;
        if (b.id && recordedBillIds.has(b.id)) return false;
        const bDate = (b as any).issueDate || (b as any).createdAt || (b as any).dueDate;
        const bYM = bDate ? getCaracasIsoDate(bDate).slice(0, 7) : currentYM;
        return bYM === currentYM;
      })
      .forEach(b => {
        const rate = Number((b as any).taxRate ?? 16);
        if (rate > 0) {
          ivaCreditoUSD += Number(b.amount || 0) * (rate / (100 + rate));
        }
      });

    ivaDebitoUSD = Math.max(0, ivaDebitoUSD);
    ivaCreditoUSD = Math.max(0, ivaCreditoUSD);
    igtfUSD = Math.max(0, igtfUSD);
    retencionesUSD = Math.max(0, retencionesUSD);
    const ivaNetoAPagarUSD = Math.max(0, ivaDebitoUSD - ivaCreditoUSD);
    const [yr, mo] = currentYM.split('-');
    const monthNames = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
    const periodLabel = `${monthNames[Math.max(0, Number(mo) - 1)] || mo} ${yr}`;

    return {
      ivaDebitoUSD,
      ivaCreditoUSD,
      ivaNetoAPagarUSD,
      igtfUSD,
      retencionesUSD,
      periodLabel
    };
  }, [allEntries, supplierBills, entriesById]);

  // Apply filters to ledger
  const filteredEntries = useMemo(() => {
    return allEntries.filter(entry => {
      // 1. Search Query
      const desc = (entry.description || '').toLowerCase();
      const cat = (entry.category || '').toLowerCase();
      const matchSearch = desc.includes(searchQuery.toLowerCase()) || cat.includes(searchQuery.toLowerCase());

      // 2. Type Filter
      const matchType = selectedType === 'all' || entry.type === selectedType;

      // 3. Category Filter
      const matchCategory = selectedCategory === 'all' || entry.category === selectedCategory;

      // 4. Method Filter
      let matchMethod = selectedMethod === 'all';
      if (!matchMethod && entry.paymentMethod) {
        const selNorm = normalizeMethodCode(selectedMethod);
        const entryNorm = normalizeMethodCode(entry.paymentMethod);
        matchMethod =
          entry.paymentMethod.toLowerCase() === selectedMethod.toLowerCase() ||
          (selNorm !== '' && selNorm === entryNorm);
      }

      // 5. Fiscal Filter
      const matchFiscal = selectedFiscalFilter === 'all' || 
        (selectedFiscalFilter === 'fiscal' && entry.isFiscal) ||
        (selectedFiscalFilter === 'non-fiscal' && !entry.isFiscal);

      // 6. Date Range
      let matchDate = true;
      if (dateRange.start) {
        matchDate = matchDate && new Date(entry.timestamp) >= new Date(dateRange.start);
      }
      if (dateRange.end) {
        // add 1 day to end date to include whole day
        const endDate = new Date(dateRange.end);
        endDate.setDate(endDate.getDate() + 1);
        matchDate = matchDate && new Date(entry.timestamp) <= endDate;
      }

      return matchSearch && matchType && matchCategory && matchMethod && matchFiscal && matchDate;
    });
  }, [allEntries, searchQuery, selectedType, selectedCategory, selectedMethod, selectedFiscalFilter, dateRange]);

  // Chart data: Income vs Expenses grouped by date
  const chartData = useMemo(() => {
    const dailyMap: Record<string, { date: string; ingresos: number; egresos: number }> = {};
    
    // Sort chronologically ascending for the chart
    const chronological = [...allEntries].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
    
    // Only take the last 15 days or entries with data to avoid cluttering
    chronological.forEach(entry => {
      if (entry.type === 'income' && entry.category === 'Abono / Saldo a Favor Cliente') return;
      const isSalesReversal = Boolean(
        entry.reversedTransactionId || (entry.reversedEntryId && entry.reversedEntryId.startsWith('sale-'))
      );
      const dateStr = new Date(entry.timestamp).toLocaleDateString([], { month: 'short', day: 'numeric' });
      if (!dailyMap[dateStr]) {
        dailyMap[dateStr] = { date: dateStr, ingresos: 0, egresos: 0 };
      }
      const amountVal = Number(entry.amount) || 0;
      if (isExpenseReversalEntry(entry)) {
        dailyMap[dateStr].egresos = Math.max(0, dailyMap[dateStr].egresos - Math.abs(amountVal));
      } else if (entry.type === 'income') {
        dailyMap[dateStr].ingresos += amountVal;
      } else if (isSalesReversal) {
        dailyMap[dateStr].ingresos = Math.max(0, dailyMap[dateStr].ingresos - Math.abs(amountVal));
      } else {
        dailyMap[dateStr].egresos += amountVal;
      }
    });

    return Object.values(dailyMap).slice(-10); // last 10 active days
  }, [allEntries, entriesById]);

  // Category breakdown data for charts (net of waste/expense reversals)
  const categoryBreakdown = useMemo(() => {
    const breakdown: Record<string, number> = {};
    allEntries.forEach(entry => {
      const amountVal = Number(entry.amount) || 0;
      const isSalesReversal = Boolean(
        entry.reversedTransactionId || (entry.reversedEntryId && entry.reversedEntryId.startsWith('sale-'))
      );
      if (isExpenseReversalEntry(entry)) {
        const origCat = getReversedExpenseCategory(entry);
        breakdown[origCat] = (breakdown[origCat] || 0) - Math.abs(amountVal);
      } else if (entry.type === 'expense' && !isSalesReversal) {
        breakdown[entry.category] = (breakdown[entry.category] || 0) + amountVal;
      }
    });

    return Object.entries(breakdown)
      .filter(([, value]) => value > 0.005)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);
  }, [allEntries, entriesById]);

  // Handle Form Input Changes with auto-calculated taxes
  const handleFormChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value, type } = e.target;
    
    if (type === 'checkbox') {
      const checked = (e.target as HTMLInputElement).checked;
      setFormData(prev => {
        const next = { ...prev, [name]: checked };
        if (name === 'isFiscal') {
          // Reset taxes if untoggled
          if (!checked) {
            next.taxAmount = 0;
            next.withholdingAmount = 0;
            next.withholdingRate = 0;
          } else {
            // Auto calculate standard 16% IVA
            next.taxAmount = next.amount * ((next.taxRate || 16) / 100);
          }
        }
        return next;
      });
    } else {
      setFormData(prev => {
        const numValue = (name === 'amount' || name === 'taxRate' || name === 'withholdingRate') ? Number(value) : value;
        const next = { ...prev, [name]: numValue };

        // Handle reactive tax calculations
        if (next.isFiscal) {
          const rate = next.taxRate || 16;
          // Calculate tax based on amount
          next.taxAmount = Number((next.amount * (rate / 100)).toFixed(2));
          
          if (next.type === 'expense' && next.withholdingRate) {
            next.withholdingAmount = Number((next.amount * (next.withholdingRate / 100)).toFixed(2));
          } else {
            next.withholdingAmount = 0;
          }
        }

        return next;
      });
    }
  };

  // Create manual entry
  const handleSubmitEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (formData.amount <= 0 || !formData.description.trim()) {
      showFinanceToast('Por favor ingrese un monto válido y una descripción.', 'error');
      return;
    }

    if (formData.type === 'income' && formData.category === 'Cobro de Crédito' && !selectedDebtClientId) {
      showFinanceToast('Por favor seleccione el cliente de crédito que está realizando el pago.', 'error');
      return;
    }

    try {
      const resolvedAccountId =
        formData.financeAccountId ||
        findAccountForEntry(financeAccounts, { paymentMethod: formData.paymentMethod })?.id ||
        '';
      const entryData = {
        ...formData,
        financeAccountId: resolvedAccountId,
        amount: Number(formData.amount),
        taxAmount: formData.isFiscal ? Number(formData.taxAmount) : 0,
        withholdingAmount: (formData.isFiscal && formData.type === 'expense') ? Number(formData.withholdingAmount) : 0,
        timestamp: new Date(formData.timestamp).toISOString()
      };

      if (editingEntry && editingEntry.id) {
        // Edit
        await updateDoc(doc(db, 'finance_entries', editingEntry.id), entryData);
        setEditingEntry(null);
      } else {
        // Add
        await addDoc(collection(db, 'finance_entries'), entryData);

        // Subtract debt from client profile
        if (formData.type === 'income' && formData.category === 'Cobro de Crédito' && selectedDebtClientId) {
          const clientRef = doc(db, 'clients', selectedDebtClientId);
          const clientSnap = await getDoc(clientRef);
          if (clientSnap.exists()) {
            const currentDebt = clientSnap.data().debt || 0;
            await updateDoc(clientRef, {
              debt: Math.max(0, currentDebt - Number(formData.amount))
            });
          }
        }
      }

      // Reset form
      setFormData({
        type: 'expense',
        category: 'Insumos',
        amount: 0,
        description: '',
        timestamp: new Date().toISOString().substring(0, 16),
        isFiscal: false,
        fiscalInvoice: '',
        taxRate: 16,
        taxAmount: 0,
        withholdingRate: 0,
        withholdingAmount: 0,
        paymentMethod: 'cash'
      });
      setSelectedDebtClientId('');
      setIsAddingEntry(false);
    } catch (err) {
      console.error('Error saving financial entry:', err);
      showFinanceToast('Error de conexión al guardar el registro financiero.', 'error');
    }
  };

  // Delete or create accounting reversal for manual entry (respects immutable ledger rules)
  const executeDeleteEntry = async (id: string, target?: FinanceEntry) => {
    try {
      await deleteDoc(doc(db, 'finance_entries', id));
      showFinanceToast('Registro eliminado correctamente.', 'success');
    } catch (err: any) {
      // Firestore audit rules keep finance_entries immutable: create an offsetting reversal entry instead
      if (target) {
        try {
          await addDoc(collection(db, 'finance_entries'), {
            type: target.type === 'income' ? 'expense' : 'income',
            category: 'Anulación / Reverso',
            amount: Number(target.amount || 0),
            description: `Reverso contable de: ${target.description || target.category} (Ref #${id.slice(0, 8)})`,
            timestamp: new Date().toISOString(),
            paymentMethod: target.paymentMethod || 'cash',
            ...(target.financeAccountId ? { financeAccountId: target.financeAccountId } : {}),
            ...(target.accountId ? { accountId: target.accountId } : {}),
            isFiscal: false,
            reversedEntryId: id
          });
          showFinanceToast(
            'Por trazabilidad contable, los asientos no se borran físicamente. Se registró un contra-asiento de reverso para dejar el saldo en cero.',
            'info'
          );
          return;
        } catch (revErr) {
          console.error('Error creating reversal entry:', revErr);
        }
      }
      console.error('Error deleting entry:', err);
      showFinanceToast('Error al anular el registro financiero.', 'error');
    }
  };

  const handleDeleteEntry = (id: string) => {
    if (id.startsWith('sale-')) {
      const targetSale = salesIncomes.find(e => e.id === id);
      if (targetSale) {
        if ((targetSale as any).isVoided) {
          showFinanceToast('Esta factura ya fue anulada mediante Nota de Crédito.', 'info');
          return;
        }
        setVoidingInvoiceModal({ entry: targetSale, reason: '', isSubmitting: false });
      }
      return;
    }

    const target = manualEntries.find(e => e.id === id);
    setFinanceConfirm({
      title: 'Reversar Asiento Contable',
      message: '¿Deseas anular o reversar contablemente este registro financiero? Se registrará un contra-asiento para mantener la trazabilidad.',
      confirmLabel: 'Confirmar Reverso',
      tone: 'warning',
      onConfirm: () => executeDeleteEntry(id, target)
    });
  };

  // Void an emitted POS invoice via immutable Nota de Crédito + stock & table restoration
  const executeVoidSaleInvoice = async () => {
    if (!voidingInvoiceModal) return;
    const { entry, reason } = voidingInvoiceModal;
    const cleanReason = reason.trim();
    if (!cleanReason) {
      showFinanceToast('Indica el motivo de la anulación para emitir la Nota de Crédito.', 'error');
      return;
    }

    const txId = (entry.id || '').replace(/^sale-/, '');
    if (!txId) return;

    setVoidingInvoiceModal(prev => (prev ? { ...prev, isSubmitting: true } : null));

    try {
      // 1. Idempotency check in Firestore
      const existingRevSnap = await getDocs(
        query(collection(db, 'finance_entries'), where('reversedTransactionId', '==', txId))
      );
      if (!existingRevSnap.empty || voidedTxIds.has(txId)) {
        setVoidingInvoiceModal(null);
        showFinanceToast('Esta factura ya contaba con una Nota de Crédito / Anulación registrada.', 'info');
        return;
      }

      const nowIso = new Date().toISOString();

      // 2. Mark transaction as voided
      const txRef = doc(db, 'transactions', txId);
      const txSnap = await getDoc(txRef);
      const txData = txSnap.exists() ? txSnap.data() : null;
      if (txSnap.exists()) {
        if (txData?.voided) {
          setVoidingInvoiceModal(null);
          showFinanceToast('Esta transacción ya había sido anulada previamente.', 'info');
          return;
        }
        await updateDoc(txRef, {
          voided: true,
          voidedAt: nowIso,
          voidReason: cleanReason,
          voidedBy: 'Administración / Finanzas'
        }).catch(() => {});
      }

      // 3. Restore orders/inventory + mark session cancelled if applicable
      let restoredUnitsMsg = '';
      if (entry.sessionId && !String(entry.sessionId).startsWith('crm-debt-')) {
        const sessRef = doc(db, 'sessions', entry.sessionId);
        const sessSnap = await getDoc(sessRef);
        const sessData = sessSnap.exists() ? sessSnap.data() : null;

        const accIds: string[] = [];
        if (entry.accountId) accIds.push(entry.accountId);
        if (Array.isArray(sessData?.accounts)) {
          sessData.accounts.forEach((a: any) => {
            if (a?.id && !accIds.includes(a.id)) accIds.push(a.id);
          });
        }
        if (!accIds.includes('default')) accIds.push('default');

        try {
          const restoreRes = await inventoryService.restoreSessionOrdersAndInventory(
            entry.sessionId,
            accIds,
            `Nota de Crédito / Anulación Factura ${entry.fiscalInvoice || txId.slice(0, 6)}`
          );
          if (restoreRes.restoredIngredientsCount > 0) {
            restoredUnitsMsg = ` · Stock restaurado (${restoreRes.restoredIngredientsCount} insumos en Kardex)`;
          }
        } catch (invErr) {
          console.error('Error restoring inventory on invoice void:', invErr);
        }

        if (sessSnap.exists()) {
          await updateDoc(sessRef, {
            status: 'cancelled',
            paymentStatus: 'voided',
            voidedAt: nowIso,
            voidReason: cleanReason,
            voidedBy: 'Administración / Finanzas'
          });

          if (sessData?.tableId && sessData?.type !== 'delivery') {
            const remainingActiveOnTable = sessions.some(
              s => s.id !== entry.sessionId && s.tableId === sessData.tableId && s.status === 'active'
            );
            if (!remainingActiveOnTable) {
              await updateDoc(doc(db, 'tables', sessData.tableId), { status: 'free' }).catch(() => {});
            }
          }
        }

        // Restore CRM creditBalance if sale was paid with Saldo a Favor
        if (normalizeMethodCode(entry.paymentMethod) === 'saldo_favor' && entry.clientId) {
          const clientRef = doc(db, 'clients', entry.clientId);
          const clientSnap = await getDoc(clientRef);
          if (clientSnap.exists()) {
            const currentBal = Number(clientSnap.data().creditBalance || 0);
            await updateDoc(clientRef, {
              creditBalance: Number((currentBal + Number(entry.amount || 0)).toFixed(2))
            });
          }
        }
      }

      // 4. Create immutable Nota de Crédito (03) reversal entry in finance_entries
      const origInvoice = entry.fiscalInvoice || `F-${txId.slice(0, 6).toUpperCase()}`;
      const ncNumber = `NC-${origInvoice}`;
      await addDoc(collection(db, 'finance_entries'), {
        type: 'expense',
        category: 'Anulación / Reverso',
        amount: Number(entry.amount || 0),
        description: `Nota de Crédito / Anulación ${origInvoice} — Motivo: ${cleanReason}`,
        timestamp: nowIso,
        paymentMethod: entry.paymentMethod || 'cash',
        ...(entry.financeAccountId ? { financeAccountId: entry.financeAccountId } : {}),
        ...(entry.accountId ? { accountId: entry.accountId } : {}),
        ...(entry.sessionId ? { sessionId: entry.sessionId, reversedSessionId: entry.sessionId } : {}),
        ...(entry.clientId ? { clientId: entry.clientId } : {}),
        ...(entry.clientName ? { clientName: entry.clientName } : {}),
        ...(entry.clientRif ? { clientRif: entry.clientRif } : {}),
        isFiscal: Boolean(entry.isFiscal),
        fiscalDocType: '03',
        affectedDoc: origInvoice,
        fiscalInvoice: ncNumber,
        taxRate: entry.taxRate ?? 16,
        taxAmount: Number(entry.taxAmount || 0),
        ...(entry.igtfAmount !== undefined ? { igtfAmount: Number(entry.igtfAmount || 0) } : {}),
        reversedEntryId: entry.id || `sale-${txId}`,
        reversedTransactionId: txId,
        voidReason: cleanReason
      });

      setVoidingInvoiceModal(null);
      showFinanceToast(
        `Factura ${origInvoice} anulada con Nota de Crédito ${ncNumber}${restoredUnitsMsg}.`,
        'success'
      );
    } catch (err) {
      console.error('Error voiding invoice:', err);
      setVoidingInvoiceModal(prev => (prev ? { ...prev, isSubmitting: false } : null));
      showFinanceToast('No se pudo completar la anulación de la factura. Intenta de nuevo.', 'error');
    }
  };

  // Start Editing manual entry
  const startEditEntry = (entry: FinanceEntry) => {
    if (entry.id?.startsWith('sale-')) {
      showFinanceToast('Las ventas automáticas de caja no se editan directamente; usa Anular / NC si necesitas reversarla.', 'info');
      return;
    }
    setEditingEntry(entry);
    setFormData({
      type: entry.type,
      category: entry.category,
      amount: entry.amount,
      description: entry.description,
      timestamp: new Date(entry.timestamp).toISOString().substring(0, 16),
      isFiscal: entry.isFiscal,
      fiscalInvoice: entry.fiscalInvoice || '',
      taxRate: entry.taxRate || 16,
      taxAmount: entry.taxAmount || 0,
      withholdingRate: entry.withholdingRate || 0,
      withholdingAmount: entry.withholdingAmount || 0,
      paymentMethod: entry.paymentMethod || 'cash'
    });
    setIsAddingEntry(true);
  };

  // Helper to compute date range for accounting export
  const getExportDateRange = () => {
    let start = new Date(exportStartDate + 'T00:00:00');
    let end = new Date(exportEndDate + 'T23:59:59');

    const now = new Date();
    if (exportPeriod === 'current_month') {
      start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0);
      end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);
    } else if (exportPeriod === 'last_month') {
      start = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0);
      end = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59);
    } else if (exportPeriod === 'current_quarter') {
      const qMonth = Math.floor(now.getMonth() / 3) * 3;
      start = new Date(now.getFullYear(), qMonth, 1, 0, 0, 0);
      end = new Date(now.getFullYear(), qMonth + 3, 0, 23, 59, 59);
    } else if (exportPeriod === 'current_year') {
      start = new Date(now.getFullYear(), 0, 1, 0, 0, 0);
      end = new Date(now.getFullYear(), 11, 31, 23, 59, 59);
    }
    return { start, end };
  };

  // Exportación Contable Multiformato (Excel / CSV / PDF)
  const handleRunAccountingExport = (overrideFormat?: 'excel' | 'csv' | 'pdf') => {
    const fmt = overrideFormat || exportFormat;
    const { start, end } = getExportDateRange();

    const exportEntries = allEntries.filter(entry => {
      const entryDate = new Date(entry.timestamp);
      if (entryDate < start || entryDate > end) return false;
      if (exportModule === 'fiscal' && !entry.isFiscal) return false;
      return true;
    });

    const totalIng = exportEntries.filter(e => e.type === 'income').reduce((acc, e) => acc + e.amount, 0);
    const totalEgr = exportEntries.filter(e => e.type === 'expense').reduce((acc, e) => acc + e.amount, 0);
    const utilNeta = totalIng - totalEgr;
    const totalIva = exportEntries.reduce((acc, e) => acc + (e.taxAmount || 0), 0);
    const totalRet = exportEntries.reduce((acc, e) => acc + (e.withholdingAmount || 0), 0);

    const restaurantName = settings?.restaurantName || 'RESTAURANTE Y CAFE';
    const RIF = settings?.rif || 'J-50012345-0';
    const periodStr = `${start.toLocaleDateString()} al ${end.toLocaleDateString()}`;

    if (fmt === 'excel') {
      // Structure compatible with MS Excel with UTF-8 BOM
      let content = '\uFEFF';
      content += `REPORTE CONTABLE Y FINANCIERO - ${restaurantName.toUpperCase()}\n`;
      content += `RIF / REGISTRO FISCAL:;${RIF}\n`;
      content += `PERIODO AUDITADO:;${periodStr}\n`;
      content += `FECHA DE GENERACION:;${new Date().toLocaleString()}\n`;
      content += `TASA OFICIAL BCV:;${exchangeRate.toFixed(2)} VES/USD\n`;
      content += `\n`;
      content += `RESUMEN CONTABLE EJECUTIVO\n`;
      content += `Total Ingresos Operativos (USD):;${totalIng.toFixed(2)};Monto Equiv. VES:;${(totalIng * exchangeRate).toFixed(2)}\n`;
      content += `Total Egresos Operativos (USD):;${totalEgr.toFixed(2)};Monto Equiv. VES:;${(totalEgr * exchangeRate).toFixed(2)}\n`;
      content += `Utilidad Neta del Ejercicio (USD):;${utilNeta.toFixed(2)};Monto Equiv. VES:;${(utilNeta * exchangeRate).toFixed(2)}\n`;
      content += `Total IVA Cobrado (USD):;${totalIva.toFixed(2)};Monto Equiv. VES:;${(totalIva * exchangeRate).toFixed(2)}\n`;
      content += `Total Retenciones (USD):;${totalRet.toFixed(2)};Monto Equiv. VES:;${(totalRet * exchangeRate).toFixed(2)}\n`;
      content += `\n`;
      content += `LIBRO DIARIO DE ASIENTOS CONTABLES (${exportEntries.length} Registros)\n`;
      content += `N_ASIENTO;FECHA;HORA;TIPO_MOVIMIENTO;CATEGORIA;CONCEPTO_DESCRIPCION;METODO_PAGO;MONTO_USD;TASA_BCV_VES;MONTO_EQUIV_VES;FACTURA_FISCAL;BASE_IMPONIBLE_USD;IVA_USD;RETENCION_USD\n`;

      exportEntries.forEach((e, idx) => {
        const d = new Date(e.timestamp);
        const fechaStr = d.toLocaleDateString();
        const horaStr = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        const tipoStr = e.type === 'income' ? 'Ingreso (Crédito)' : 'Egreso (Débito)';
        const catStr = e.category.replace(/;/g, ',');
        const descStr = e.description.replace(/;/g, ',').replace(/\n/g, ' ');
        const metodoStr = getPaymentMethodText(e.paymentMethod);
        const montoUSD = e.amount.toFixed(2);
        const tasaBCV = exchangeRate.toFixed(2);
        const montoVES = (e.amount * exchangeRate).toFixed(2);
        const factFiscal = e.fiscalInvoice || 'N/A';
        const baseImp = e.isFiscal ? (e.amount - (e.taxAmount || 0)).toFixed(2) : '0.00';
        const ivaUSD = (e.taxAmount || 0).toFixed(2);
        const retUSD = (e.withholdingAmount || 0).toFixed(2);

        content += `${idx + 1};${fechaStr};${horaStr};${tipoStr};${catStr};${descStr};${metodoStr};${montoUSD};${tasaBCV};${montoVES};${factFiscal};${baseImp};${ivaUSD};${retUSD}\n`;
      });

      const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.setAttribute('href', url);
      link.setAttribute('download', `Reporte_Contable_Excel_${restaurantName.replace(/\s+/g, '_')}_${getCaracasIsoDate()}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } else if (fmt === 'csv') {
      // Technical CSV for accounting software (Profit, Galac, Saint, SAP, Odoo)
      let content = `FECHA,HORA,TIPO,CATEGORIA,CONCEPTO,METODO_PAGO,FACTURA_FISCAL,MONTO_USD,TASA_BCV,MONTO_VES,IVA_USD,RETENCION_USD\n`;

      exportEntries.forEach((e) => {
        const d = new Date(e.timestamp);
        const fechaStr = getCaracasIsoDate(e.timestamp);
        const horaStr = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        const tipoStr = e.type.toUpperCase();
        const catStr = `"${e.category.replace(/"/g, '""')}"`;
        const descStr = `"${e.description.replace(/"/g, '""').replace(/\n/g, ' ')}"`;
        const metodoStr = e.paymentMethod.toUpperCase();
        const factFiscal = `"${(e.fiscalInvoice || 'N/A').replace(/"/g, '""')}"`;
        const montoUSD = e.amount.toFixed(2);
        const tasaBCV = exchangeRate.toFixed(2);
        const montoVES = (e.amount * exchangeRate).toFixed(2);
        const ivaUSD = (e.taxAmount || 0).toFixed(2);
        const retUSD = (e.withholdingAmount || 0).toFixed(2);

        content += `${fechaStr},${horaStr},${tipoStr},${catStr},${descStr},${metodoStr},${factFiscal},${montoUSD},${tasaBCV},${montoVES},${ivaUSD},${retUSD}\n`;
      });

      const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.setAttribute('href', url);
      link.setAttribute('download', `Export_Contable_Sistemas_${getCaracasIsoDate()}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } else if (fmt === 'pdf') {
      window.print();
    }
  };

  // Export ledger shortcut
  const exportToCSV = () => {
    setIsExportModalOpen(true);
  };

  // Print current list
  const triggerPrint = () => {
    window.print();
  };

  // Submit new Supplier Bill (Cuentas por Pagar)
  const handleSubmitBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (billFormData.amount <= 0 || !billFormData.supplierName.trim()) {
      showFinanceToast('Por favor ingrese un monto válido y un nombre de proveedor.', 'error');
      return;
    }

    try {
      const billData = {
        ...billFormData,
        amount: Number(billFormData.amount),
        status: 'pending' as const,
        timestamp: new Date().toISOString()
      };

      await addDoc(collection(db, 'supplier_bills'), billData);

      // Reset form
      setBillFormData({
        supplierName: '',
        amount: 0,
        description: '',
        dueDate: getCaracasIsoDate(Date.now() + 15 * 24 * 60 * 60 * 1000),
        isFiscal: false,
        fiscalInvoice: '',
        category: 'Insumos',
        paymentMethod: 'cash'
      });
      setIsAddingBill(false);
      showFinanceToast('Factura por pagar registrada correctamente.', 'success');
    } catch (err) {
      console.error('Error saving supplier bill:', err);
      showFinanceToast('Error de conexión al guardar la cuenta por pagar.', 'error');
    }
  };

  // Delete Supplier Bill
  const handleDeleteBill = (id: string) => {
    const bill = supplierBills.find(b => b.id === id);
    setFinanceConfirm({
      title: 'Eliminar Cuenta por Pagar (CxP)',
      message: `¿Deseas eliminar la cuenta por pagar${bill ? ` de "${bill.supplierName}" (${formatPrice(bill.amount)})` : ''} de forma permanente? Esta acción no se puede deshacer.`,
      confirmLabel: 'Eliminar CxP',
      tone: 'danger',
      onConfirm: async () => {
        try {
          await deleteDoc(doc(db, 'supplier_bills', id));
          showFinanceToast('Cuenta por pagar eliminada.', 'success');
        } catch (err) {
          console.error('Error deleting supplier bill:', err);
          showFinanceToast('Error al eliminar la cuenta por pagar.', 'error');
        }
      }
    });
  };

  // Pay Supplier Bill
  const handlePayBill = async (bill: SupplierBill, method: string) => {
    if (!bill.id) return;
    try {
      // 1. Update bill status
      await updateDoc(doc(db, 'supplier_bills', bill.id), {
        status: 'paid',
        paymentMethod: method,
        paidAt: new Date().toISOString()
      });

      // 2. Add as manual expense in ledger
      const taxRateValue = bill.isFiscal ? 16 : 0;
      const calculatedTaxAmount = bill.isFiscal ? Number((bill.amount * (16 / 116)).toFixed(2)) : 0;

      await addDoc(collection(db, 'finance_entries'), {
        type: 'expense',
        category: bill.category || 'Insumos',
        amount: Number(bill.amount),
        description: `Pago a Proveedor: ${bill.supplierName} - ${bill.description}`,
        timestamp: new Date().toISOString(),
        isFiscal: bill.isFiscal,
        supplierBillId: bill.id,
        supplierName: bill.supplierName,
        fiscalInvoice: bill.fiscalInvoice || '',
        taxRate: taxRateValue,
        taxAmount: calculatedTaxAmount,
        withholdingRate: 0,
        withholdingAmount: 0,
        paymentMethod: method
      });

      setPayingBillId(null);
      showFinanceToast('Pago de cuenta por pagar registrado en el Libro Mayor.', 'success');
    } catch (err) {
      console.error('Error processing bill payment:', err);
      showFinanceToast('Error al procesar el pago de la cuenta por pagar.', 'error');
    }
  };

  if (isLoading) {
    return (
      <div className="flex justify-center items-center py-40">
        <div className="w-10 h-10 border-4 border-black border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="w-full min-w-0 flex-1 flex flex-col space-y-5 pb-16 min-h-full">
      {!(isAddingBill || isAddingEntry || selectedDetailEntry || isExportModalOpen) && (
        <>
      <ERPPageHeader
        icon={<Wallet size={20} />}
        title="Finanzas & Flujo de Caja"
        subtitle="Cierre diario, abonos de crédito, conciliación y utilidades netas"
        actions={
          <>
            <button
              onClick={() => setIsExportModalOpen(true)}
              className="flex items-center gap-2 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs shadow-2xs transition-all cursor-pointer"
            >
              <Download size={14} />
              <span>Exportar Reporte</span>
            </button>

            <button
              onClick={() => {
                setEditingEntry(null);
                setFormData({
                  type: 'expense',
                  category: 'Insumos',
                  amount: 0,
                  description: '',
                  timestamp: new Date().toISOString().substring(0, 16),
                  isFiscal: false,
                  fiscalInvoice: '',
                  taxRate: 16,
                  taxAmount: 0,
                  withholdingRate: 0,
                  withholdingAmount: 0,
                  paymentMethod: 'cash'
                });
                setIsAddingEntry(true);
              }}
              className="flex items-center gap-2 px-4 py-2 btn-brand rounded-xl font-bold text-xs cursor-pointer"
            >
              <PlusCircle size={15} />
              <span>Registrar Movimiento</span>
            </button>
          </>
        }
      />

      {/* UNIFIED WHITE SUB-MENU BAR (Exact Reference POS ERP Style) */}
      <ERPSubMenuTabs
        activeId={activeTab}
        onChange={(id) => setActiveTab(id as FinanceTab)}
        tabs={[
          { id: 'overview', label: 'Resumen & Utilidades', icon: <TrendingUp size={14} /> },
          {
            id: 'receivables',
            label: 'Por Cobrar (CxC)',
            icon: <CreditCard size={14} />,
            badge: clients.filter(c => (c.debt || 0) > 0).length || undefined
          },
          {
            id: 'payable',
            label: 'Por Pagar (CxP)',
            icon: <Briefcase size={14} />,
            badge: supplierBills.filter(b => b.status === 'pending').length || undefined
          },
          {
            id: 'cashflow',
            label: 'Calendario de Pagos & Flujo',
            icon: <Calendar size={14} />
          },
          {
            id: 'accounts',
            label: 'Bancos y Cuentas',
            icon: <Landmark size={14} />,
            badge: financeAccounts.length
          },
          {
            id: 'ledger',
            label: 'Libro Mayor',
            icon: <BookOpen size={14} />,
            badge: allEntries.length
          },
          { id: 'fiscal', label: 'Impuestos SENIAT & IGTF', icon: <FileText size={14} /> },
          { id: 'pl', label: 'Estado P&L', icon: <Calculator size={14} /> }
        ]}
      />

      {/* Tabs Content */}
      <AnimatePresence mode="wait">
        <motion.div
          key={activeTab}
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -12 }}
          transition={{ duration: 0.15 }}
          className="w-full min-w-0"
        >
          {/* TAB 1: OVERVIEW & FLOW (Matching Reference Frame 004) */}
          {activeTab === 'overview' && (
            <div className="space-y-5">
              {/* 6-Card Semantic KPI Strip (Exact Reference Frame 004) */}
              <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3.5">
                <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col justify-between">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Ingresos Totales (Caja)</span>
                    <span className="text-[9px] font-extrabold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded-md">Real</span>
                  </div>
                  <div className="mt-2">
                    <div className="text-lg sm:text-xl font-extrabold font-mono tabular-nums text-slate-900">
                      {formatPrice(stats.totalIncomes)}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-400 mt-0.5">
                      {formatBs(toBolivares(stats.totalIncomes))}
                    </div>
                  </div>
                </div>

                <div className="bg-rose-50/70 p-4 rounded-2xl border border-rose-200/70 shadow-2xs flex flex-col justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-rose-700">Egresos & Gastos</span>
                  <div className="mt-2">
                    <div className="text-lg sm:text-xl font-extrabold font-mono tabular-nums text-rose-800">
                      {formatPrice(stats.totalExpenses)}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-rose-600/80 mt-0.5">
                      {formatBs(toBolivares(stats.totalExpenses))}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setActiveTab('receivables')}
                  className="bg-purple-50/70 hover:bg-purple-50 p-4 rounded-2xl border border-purple-200/70 shadow-2xs flex flex-col justify-between text-left transition-colors cursor-pointer"
                >
                  <span className="text-[10px] font-bold uppercase tracking-wider text-purple-700">Por Cobrar (CxC)</span>
                  <div className="mt-2">
                    <div className="text-lg sm:text-xl font-extrabold font-mono tabular-nums text-purple-900">
                      {formatPrice(clients.reduce((sum, c) => sum + (c.debt || 0), 0))}
                    </div>
                    <div className="text-[11px] text-purple-600 font-semibold mt-0.5">
                      Deudores activos: {clients.filter(c => (c.debt || 0) > 0).length}
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('payable')}
                  className="bg-white hover:bg-amber-50/40 p-4 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col justify-between text-left transition-colors cursor-pointer"
                >
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Por Pagar (CxP)</span>
                  <div className="mt-2">
                    <div className="text-lg sm:text-xl font-extrabold font-mono tabular-nums text-amber-600">
                      {formatPrice(stats.totalPendingPayable)}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Pendientes: {supplierBills.filter(b => b.status === 'pending').length} facturas
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('fiscal')}
                  className="bg-indigo-50/70 hover:bg-indigo-50 p-4 rounded-2xl border border-indigo-200/70 shadow-2xs flex flex-col justify-between text-left transition-colors cursor-pointer"
                >
                  <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-700">
                    IVA Neto · {seniatSummary?.periodLabel || currentMonthTaxStats.periodLabel}
                  </span>
                  <div className="mt-2">
                    <div className="text-lg sm:text-xl font-extrabold font-mono tabular-nums text-indigo-900">
                      {formatPrice(
                        seniatSummary
                          ? (seniatSummary.ivaNetoAPagarUSD ?? Math.max(0, seniatSummary.ivaDebitoUSD - seniatSummary.ivaCreditoUSD))
                          : currentMonthTaxStats.ivaNetoAPagarUSD
                      )}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-indigo-600/80 mt-0.5">
                      IGTF: {formatPrice(seniatSummary ? seniatSummary.igtfUSD : currentMonthTaxStats.igtfUSD)}
                    </div>
                  </div>
                </button>

                <div className="bg-emerald-50/70 p-4 rounded-2xl border border-emerald-200/70 shadow-2xs flex flex-col justify-between">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">Utilidad Neta Real</span>
                    <span className="text-[9px] font-extrabold text-emerald-800 bg-emerald-100/80 px-1.5 py-0.5 rounded-md">
                      {stats.netProfit >= 0 ? 'Ganancia' : 'Déficit'}
                    </span>
                  </div>
                  <div className="mt-2">
                    <div className={`text-lg sm:text-xl font-extrabold font-mono tabular-nums ${stats.netProfit >= 0 ? 'text-emerald-800' : 'text-rose-700'}`}>
                      {formatPrice(stats.netProfit)}
                    </div>
                    <div className="text-[11px] text-emerald-700 font-semibold mt-0.5 tabular-nums">
                      Margen: {stats.netMargin.toFixed(1)}%
                    </div>
                  </div>
                </div>
              </div>

              {/* Recaudación por Método de Pago (Exact Reference Frame 004 card) */}
              {(() => {
                const incomeEntries = allEntries.filter(
                  e =>
                    e.type === 'income' &&
                    !e.isVoided &&
                    e.category !== 'Abono / Saldo a Favor Cliente' &&
                    !isExpenseReversalEntry(e)
                );
                const sumBy = (pred: (m: string) => boolean) =>
                  incomeEntries.filter(e => pred((e.paymentMethod || '').toLowerCase())).reduce((s, e) => s + (e.amount || 0), 0);
                const pagoMovilSum = sumBy(m => m === 'pagomovil' || m === 'pago_movil');
                const cardSum = sumBy(m => m === 'card' || m === 'punto');
                const cashSum = sumBy(m => m === 'cash' || m === 'divisa' || m === 'efectivo_bs');
                const zelleSum = sumBy(m => m === 'zelle' || m === 'bank_transfer' || m === 'transfer_bank');
                const copEntries = incomeEntries.filter(e => {
                  const m = (e.paymentMethod || '').toLowerCase();
                  return m === 'pesos_cop' || m === 'cop' || m === 'efectivo_cop' || m === 'pesos';
                });
                const copSumUSD = copEntries.reduce((s, e) => s + (e.amount || 0), 0);
                const copSumNative = copEntries.reduce(
                  (s, e) => s + (e.amountCOP && e.amountCOP > 0 ? e.amountCOP : toCOP(e.amount || 0)),
                  0
                );
                return (
                  <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-2xs space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-extrabold text-slate-900">Recaudación por Método de Pago</h3>
                      <span className="text-xs font-mono font-bold text-slate-500 tabular-nums">
                        Total: {formatPrice(stats.totalIncomes)}
                      </span>
                    </div>
                    <div className={`grid grid-cols-1 sm:grid-cols-2 gap-3 ${copSumUSD > 0 ? 'lg:grid-cols-5' : 'lg:grid-cols-4'}`}>
                      <div className="bg-slate-50/80 border border-slate-200/60 rounded-xl p-4">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Pago Móvil</span>
                        <span className="text-base font-extrabold font-mono tabular-nums text-slate-900 block mt-1">{formatPrice(pagoMovilSum)}</span>
                        <span className="text-[11px] font-mono tabular-nums text-slate-400 block mt-0.5">{formatBs(toBolivares(pagoMovilSum))}</span>
                      </div>
                      <div className="bg-slate-50/80 border border-slate-200/60 rounded-xl p-4">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Punto / Tarjeta (POS)</span>
                        <span className="text-base font-extrabold font-mono tabular-nums text-slate-900 block mt-1">{formatPrice(cardSum)}</span>
                        <span className="text-[11px] font-mono tabular-nums text-slate-400 block mt-0.5">{formatBs(toBolivares(cardSum))}</span>
                      </div>
                      <div className="bg-slate-50/80 border border-slate-200/60 rounded-xl p-4">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Efectivo ({currencySymbol} / Bs.)</span>
                        <span className="text-base font-extrabold font-mono tabular-nums text-slate-900 block mt-1">{formatPrice(cashSum)}</span>
                        <span className="text-[11px] text-slate-400 block mt-0.5">En Caja</span>
                      </div>
                      <div className="bg-slate-50/80 border border-slate-200/60 rounded-xl p-4">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Zelle / Transferencias</span>
                        <span className="text-base font-extrabold font-mono tabular-nums text-slate-900 block mt-1">{formatPrice(zelleSum)}</span>
                        <span className="text-[11px] text-slate-400 block mt-0.5">{activeCurrency} Directo</span>
                      </div>
                      {copSumUSD > 0 && (
                        <div className="bg-amber-50/80 border border-amber-200/70 rounded-xl p-4">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800 block">🇨🇴 Pesos (COP)</span>
                          <span className="text-base font-extrabold font-mono tabular-nums text-amber-950 block mt-1">{formatPrice(copSumUSD)}</span>
                          <span className="text-[11px] font-mono tabular-nums text-amber-700 font-bold block mt-0.5">
                            {formatCOP(copSumNative)}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* Charts Section */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                {/* Cash Flow Line Chart */}
                <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/80 shadow-2xs lg:col-span-2 min-w-0">
                  <div className="flex justify-between items-center mb-6">
                    <div>
                      <h3 className="text-base font-extrabold text-slate-900">Historial de Flujo de Caja ({currencySymbol} {activeCurrency})</h3>
                      <p className="text-xs text-slate-400">Tendencia histórica de ingresos vs egresos operacionales diarios.</p>
                    </div>
                  </div>
                  
                  {chartData.length === 0 ? (
                    <div className="h-[280px] flex items-center justify-center text-slate-400 bg-slate-50 rounded-2xl border border-dashed text-xs">
                      No hay suficientes transacciones para graficar el flujo.
                    </div>
                  ) : (
                    <SafeChartContainer className="h-[280px] w-full min-w-0">
                      <AreaChart data={chartData} margin={{ top: 10, right: 14, left: 6, bottom: 0 }}>
                        <defs>
                          <linearGradient id="colorIngresos" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#10b981" stopOpacity={0.2}/>
                            <stop offset="95%" stopColor="#10b981" stopOpacity={0}/>
                          </linearGradient>
                          <linearGradient id="colorEgresos" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#f43f5e" stopOpacity={0.2}/>
                            <stop offset="95%" stopColor="#f43f5e" stopOpacity={0}/>
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                        <XAxis dataKey="date" tickLine={false} axisLine={false} tick={{ fontSize: 10, fill: '#94a3b8' }} />
                        <YAxis width={64} tickLine={false} axisLine={false} tick={{ fontSize: 10, fill: '#94a3b8' }} />
                        <Tooltip 
                          contentStyle={{ backgroundColor: '#0f172a', borderRadius: '16px', border: 'none', color: '#fff' }}
                          labelStyle={{ fontWeight: 'bold', fontSize: '11px', color: '#94a3b8' }}
                          itemStyle={{ fontSize: '12px' }}
                        />
                        <Legend verticalAlign="top" height={36} iconType="circle" />
                        <Area type="monotone" name={`Ingresos (${currencySymbol})`} dataKey="ingresos" stroke="#10b981" strokeWidth={2.5} fillOpacity={1} fill="url(#colorIngresos)" />
                        <Area type="monotone" name={`Egresos (${currencySymbol})`} dataKey="egresos" stroke="#f43f5e" strokeWidth={2.5} fillOpacity={1} fill="url(#colorEgresos)" />
                      </AreaChart>
                    </SafeChartContainer>
                  )}
                </div>

                {/* Expense Breakdown */}
                <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col justify-between">
                  <div>
                    <h3 className="text-base font-extrabold text-slate-900 mb-1">Distribución de Egresos</h3>
                    <p className="text-xs text-slate-400 mb-6">Categorías de gasto registradas en el mes actual.</p>

                    {categoryBreakdown.length === 0 ? (
                      <div className="py-12 text-center text-slate-300 italic text-xs">
                        No se han registrado egresos operacionales todavía.
                      </div>
                    ) : (
                      <div className="space-y-4">
                        {categoryBreakdown.map((item, index) => {
                          const percent = stats.totalExpenses > 0 ? Math.min(100, Math.max(0, (item.value / stats.totalExpenses) * 100)) : 0;
                          const colors = ['bg-rose-500', 'bg-indigo-500', 'bg-amber-500', 'bg-sky-500', 'bg-purple-500', 'bg-slate-500'];
                          const color = colors[index % colors.length];

                          return (
                            <div key={item.name} className="space-y-1">
                              <div className="flex justify-between text-xs font-semibold">
                                <span className="text-slate-700">{item.name}</span>
                                <span className="text-slate-900 font-bold">{formatPrice(item.value)} ({percent.toFixed(0)}%)</span>
                              </div>
                              <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                                <div className={`${color} h-full rounded-full`} style={{ width: `${percent}%` }} />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Slider to adjust simulation cost */}
                  <div className="mt-6 pt-5 border-t border-slate-100 bg-slate-50 p-4 rounded-2xl">
                    <div className="flex justify-between text-xs font-bold text-slate-700 mb-1">
                      <span>Simulador Food Cost: {foodCostPercent}%</span>
                      <span className="text-emerald-600">Utilidad: {100 - foodCostPercent}%</span>
                    </div>
                    <input 
                      type="range" 
                      min="10" 
                      max="70" 
                      value={foodCostPercent} 
                      onChange={e => setFoodCostPercent(Number(e.target.value))}
                      className="w-full accent-black h-1 bg-slate-200 rounded-lg cursor-pointer"
                    />
                    <p className="text-[9px] text-slate-400 leading-normal mt-1.5">
                      Ajusta este porcentaje si no registras los insumos del inventario manualmente como egreso para modelar tu costo promedio de producción.
                    </p>
                  </div>
                </div>
              </div>

              {/* Real Treasury Accounts Summary Card (Clean light enterprise card) */}
              <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/80 shadow-2xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-extrabold text-slate-900">Saldos Reales por Cuenta & Tesorería</h3>
                    <p className="text-slate-500 text-xs mt-0.5">
                      Disponibilidad real por método de pago incluyendo saldos iniciales y transferencias entre cuentas.
                    </p>
                  </div>
                  <button
                    onClick={() => setActiveTab('accounts')}
                    className="px-4 py-2 btn-brand rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer shrink-0 self-start sm:self-auto"
                  >
                    <ArrowLeftRight size={14} />
                    <span>Gestionar Cuentas y Transferir</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 pt-3 border-t border-slate-100">
                  {treasurySummary.computedAccounts.slice(0, 8).map(acc => {
                    const isVes = acc.displayCurrency === 'VES';
                    return (
                      <div key={acc.id} className="p-3.5 rounded-xl bg-slate-50/80 border border-slate-200/70">
                        <span className="text-[11px] text-slate-500 font-semibold block truncate">
                          {acc.name}
                        </span>
                        <span className={`text-base font-extrabold font-mono tabular-nums mt-1 block ${acc.realBalance < 0 ? 'text-rose-600' : 'text-slate-900'}`}>
                          {isVes ? formatBs(toBolivares(acc.realBalance)) : formatPrice(acc.realBalance)}
                        </span>
                        <span className="text-[10px] text-slate-400 font-mono tabular-nums block mt-0.5">
                          {isVes ? formatPrice(acc.realBalance) : formatBs(toBolivares(acc.realBalance))}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: LEDGER (LIBRO DE DIARIO) */}
          {activeTab === 'ledger' && (
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-6">
              {/* Filters Header */}
              <div className="space-y-4 mb-8">
                <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4">
                  <div>
                    <h3 className="text-lg font-bold text-slate-900">Libro Diario General de Cuentas</h3>
                    <p className="text-xs text-slate-400">Listado consolidado de cobros por caja y egresos administrativos de la empresa.</p>
                  </div>
                  
                  {/* Export buttons */}
                  <div className="flex gap-2 w-full sm:w-auto">
                    <button 
                      onClick={exportToCSV}
                      className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2 btn-brand rounded-xl text-xs font-bold cursor-pointer"
                    >
                      <Download size={14} />
                      Descargar Reporte CSV
                    </button>
                    <button 
                      onClick={triggerPrint}
                      className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2 bg-white border border-slate-200/80 text-slate-700 hover:bg-slate-50 rounded-xl text-xs font-bold transition-all cursor-pointer"
                    >
                      <Printer size={14} />
                      Imprimir Libro
                    </button>
                  </div>
                </div>

                {/* Filter Controls Row */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-4 border-t border-slate-50">
                  {/* Search Description */}
                  <div className="relative">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input 
                      type="text" 
                      placeholder="Buscar descripción..."
                      value={searchQuery}
                      onChange={e => setSearchQuery(e.target.value)}
                      className="pl-9 pr-3 py-2.5 w-full bg-slate-50 border border-slate-100 rounded-xl text-xs outline-none focus:border-black font-semibold"
                    />
                  </div>

                  {/* Type Filter */}
                  <select
                    value={selectedType}
                    onChange={e => setSelectedType(e.target.value)}
                    className="bg-slate-50 border border-slate-100 rounded-xl py-2 px-3 text-xs font-bold text-slate-600 outline-none focus:border-black cursor-pointer"
                  >
                    <option value="all">📍 Todos los Tipos</option>
                    <option value="income">🟢 Ingresos</option>
                    <option value="expense">🔴 Egresos</option>
                  </select>

                  {/* Method Filter (Synced with registered payment methods + CRM Saldo a Favor) */}
                  <select
                    value={selectedMethod}
                    onChange={e => setSelectedMethod(e.target.value)}
                    className="bg-slate-50 border border-slate-100 rounded-xl py-2 px-3 text-xs font-bold text-slate-600 outline-none focus:border-black cursor-pointer"
                  >
                    <option value="all">💳 Todos los Métodos</option>
                    {enabledFinancePaymentMethods.map((m: any) => (
                      <option key={m.id} value={m.id}>
                        {getPaymentMethodText(m.id)}
                      </option>
                    ))}
                    <option value="saldo_favor">💰 Saldo a Favor (CRM)</option>
                    <option value="abono_crm">📥 Abono Recibido (CRM)</option>
                  </select>

                  {/* Fiscal Filter */}
                  <select
                    value={selectedFiscalFilter}
                    onChange={e => setSelectedFiscalFilter(e.target.value)}
                    className="bg-slate-50 border border-slate-100 rounded-xl py-2 px-3 text-xs font-bold text-slate-600 outline-none focus:border-black cursor-pointer"
                  >
                    <option value="all">⚖️ Todos los Registros</option>
                    <option value="fiscal">🧾 Con Factura Fiscal</option>
                    <option value="non-fiscal">📝 Sin Factura Fiscal</option>
                  </select>

                  {/* Category Filter */}
                  <select
                    value={selectedCategory}
                    onChange={e => setSelectedCategory(e.target.value)}
                    className="bg-slate-50 border border-slate-100 rounded-xl py-2 px-3 text-xs font-bold text-slate-600 outline-none focus:border-black cursor-pointer"
                  >
                    <option value="all">📁 Todas las Categorías</option>
                    <option value="Ventas de Restaurante">Ventas de Restaurante</option>
                    <option value="Insumos">Insumos e Ingredientes</option>
                    <option value="Nómina">Nómina y Personal</option>
                    <option value="Alquiler">Alquiler de Local</option>
                    <option value="Servicios">Servicios Públicos (Luz/Internet)</option>
                    <option value="Marketing">Marketing y Publicidad</option>
                    <option value="Impuestos">Impuestos / Tasas Municipales</option>
                    <option value="Aporte de Capital">Aporte de Capital</option>
                    <option value="Eventos Especiales">Eventos Especiales</option>
                    <option value="Otros Egresos">Otros Egresos</option>
                  </select>
                </div>

                {/* Date Filter Row */}
                <div className="flex flex-wrap gap-4 items-center bg-slate-50 p-3 rounded-2xl">
                  <span className="text-[10px] font-black uppercase text-slate-400 flex items-center gap-1.5"><Calendar size={12} /> Rango de Fechas:</span>
                  <div className="flex items-center gap-2">
                    <input 
                      type="date" 
                      value={dateRange.start}
                      onChange={e => setDateRange(prev => ({ ...prev, start: e.target.value }))}
                      className="bg-white border border-slate-100 rounded-lg px-2.5 py-1 text-xs outline-none font-semibold text-slate-600 cursor-pointer"
                    />
                    <span className="text-slate-400 text-xs">hasta</span>
                    <input 
                      type="date" 
                      value={dateRange.end}
                      onChange={e => setDateRange(prev => ({ ...prev, end: e.target.value }))}
                      className="bg-white border border-slate-100 rounded-lg px-2.5 py-1 text-xs outline-none font-semibold text-slate-600 cursor-pointer"
                    />
                  </div>
                  {(dateRange.start || dateRange.end) && (
                    <button 
                      onClick={() => setDateRange({ start: '', end: '' })}
                      className="text-xs text-rose-500 hover:text-rose-700 font-bold"
                    >
                      Limpiar rango
                    </button>
                  )}
                </div>
              </div>

              {/* Entries Table */}
              {filteredEntries.length === 0 ? (
                <div className="text-center py-20 bg-slate-50 rounded-2xl border border-dashed border-slate-200">
                  <SlidersHorizontal size={40} className="mx-auto text-slate-300 mb-3" />
                  <p className="text-sm font-bold text-slate-600">No se encontraron movimientos financieros</p>
                  <p className="text-xs text-slate-400 mt-0.5">Modifica los filtros de búsqueda o registra un nuevo movimiento.</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-100 text-[10px] font-black uppercase tracking-widest text-slate-400">
                        <th className="pb-4 font-bold">Concepto / Descripción</th>
                        <th className="pb-4 font-bold">Tipo y Categoría</th>
                        <th className="pb-4 font-bold">Fecha de Registro</th>
                        <th className="pb-4 font-bold">Estatus Fiscal</th>
                        <th className="pb-4 font-bold">Método</th>
                        <th className="pb-4 font-bold text-right">Monto ({currencySymbol} {activeCurrency} / Bs.)</th>
                        <th className="pb-4 font-bold text-center">Acción</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs font-medium">
                      {filteredEntries.map((entry) => {
                        const isIncome = entry.type === 'income';
                        const isExpenseReversal = isExpenseReversalEntry(entry);
                        const isAutomatic = (entry as any).isAutomatic;
                        const methodDisplay = isExpenseReversal
                          ? '📦 Reverso de Merma / Ajuste Inv.'
                          : getPaymentMethodLabel(entry.paymentMethod || '');
                        
                        return (
                          <tr 
                            key={entry.id} 
                            onClick={() => setSelectedDetailEntry(entry)}
                            className="hover:bg-slate-50/50 transition-colors cursor-pointer"
                          >
                            {/* Concept / Desc */}
                            <td className="py-4 max-w-[280px]">
                              <span className={`font-bold block truncate ${entry.isVoided ? 'text-slate-400 line-through' : 'text-slate-900'}`} title={entry.description}>
                                {entry.description}
                              </span>
                              <div className="flex flex-wrap items-center gap-1 mt-1">
                                {isAutomatic && (
                                  <span className="inline-flex text-[8px] font-bold uppercase tracking-wider px-2 py-0.5 bg-sky-50 text-sky-600 rounded-md border border-sky-100">
                                    Autogenerado Caja
                                  </span>
                                )}
                                {isExpenseReversal && (
                                  <span className="inline-flex text-[8px] font-extrabold uppercase tracking-wider px-2 py-0.5 bg-amber-50 text-amber-800 rounded-md border border-amber-200">
                                    Reverso de Merma (No Efectivo)
                                  </span>
                                )}
                                {entry.isVoided && (
                                  <span className="inline-flex text-[8px] font-extrabold uppercase tracking-wider px-2 py-0.5 bg-rose-50 text-rose-600 rounded-md border border-rose-200">
                                    Anulada (NC)
                                  </span>
                                )}
                                {entry.fiscalDocType === '03' && (
                                  <span className="inline-flex text-[8px] font-extrabold uppercase tracking-wider px-2 py-0.5 bg-amber-50 text-amber-700 rounded-md border border-amber-200">
                                    Nota de Crédito
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* Type and Cat */}
                            <td className="py-4">
                              <span className={`inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full ${
                                isExpenseReversal
                                  ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                  : isIncome
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-100'
                                    : 'bg-rose-50 text-rose-700 border border-rose-100'
                              }`}>
                                <span className={`w-1.5 h-1.5 rounded-full ${
                                  isExpenseReversal ? 'bg-amber-500' : isIncome ? 'bg-emerald-500' : 'bg-rose-500'
                                }`} />
                                {isExpenseReversal ? 'Ajuste Inv.' : entry.category}
                              </span>
                            </td>

                            {/* Timestamp */}
                            <td className="py-4 pr-4 text-slate-500 font-mono text-[11px] whitespace-nowrap">
                              {new Date(entry.timestamp).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}
                            </td>

                            {/* Fiscal invoice status */}
                            <td className="py-4 pr-3 whitespace-nowrap">
                              {entry.isFiscal ? (
                                <div className="space-y-0.5">
                                  <span className="text-[10px] bg-slate-900 text-white font-mono px-1.5 py-0.5 rounded uppercase font-black">
                                    {entry.fiscalDocType === '03' ? 'NOTA CRÉDITO' : 'FACTURA'}
                                  </span>
                                  <span className="text-[9px] text-slate-400 font-mono block">
                                    {entry.fiscalInvoice || 'Sin número'}
                                  </span>
                                </div>
                              ) : (
                                <span className="text-slate-400 text-[10px] font-bold">No Fiscal</span>
                              )}
                            </td>

                            {/* Payment Method */}
                            <td className="py-4">
                              <span className={`font-bold uppercase tracking-wider text-[9px] whitespace-nowrap ${isExpenseReversal ? 'text-amber-700' : 'text-slate-600'}`}>
                                {methodDisplay}
                              </span>
                            </td>

                            {/* Amount USD/VES */}
                            <td className="py-4 text-right">
                              <span className={`font-black text-sm block ${
                                entry.isVoided
                                  ? 'text-slate-400 line-through'
                                  : isExpenseReversal
                                    ? 'text-amber-700'
                                    : isIncome
                                      ? 'text-emerald-600'
                                      : 'text-slate-900'
                              }`}>
                                {isExpenseReversal ? `-${formatPrice(Math.abs(Number(entry.amount) || 0))} (rev.)` : `${isIncome ? '+' : '-'}${formatPrice(entry.amount)}`}
                              </span>
                              <span className="text-[10px] text-slate-400 font-mono font-bold block">
                                {(entry.paymentMethod || '').toLowerCase() === 'pesos_cop' || entry.currency === 'COP'
                                  ? `${formatCOP(entry.amountCOP || toCOP(entry.amount))} · ${formatBs(toBolivares(entry.amount))}`
                                  : formatBs(toBolivares(entry.amount))}
                              </span>
                            </td>

                            {/* Action Buttons */}
                            <td className="py-4 text-center" onClick={(e) => e.stopPropagation()}>
                              {isAutomatic ? (
                                entry.isVoided ? (
                                  <span className="inline-flex px-2 py-0.5 rounded-md bg-rose-50 text-rose-600 border border-rose-200 text-[10px] font-extrabold">
                                    Anulada
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setVoidingInvoiceModal({ entry, reason: '', isSubmitting: false })}
                                    className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[10px] font-extrabold transition-all cursor-pointer whitespace-nowrap"
                                    title="Anular Factura y Emitir Nota de Crédito"
                                  >
                                    Anular / NC
                                  </button>
                                )
                              ) : (
                                <div className="flex items-center justify-center gap-1.5">
                                  <button
                                    onClick={() => startEditEntry(entry)}
                                    className="p-1.5 text-slate-400 hover:text-black hover:bg-slate-100 rounded-lg transition-all cursor-pointer"
                                    title="Editar Registro"
                                  >
                                    <Edit3 size={14} />
                                  </button>
                                  <button
                                    onClick={() => handleDeleteEntry(entry.id!)}
                                    className="p-1.5 text-rose-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-all cursor-pointer"
                                    title="Reversar / Eliminar Registro"
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB: CUENTAS POR COBRAR (CxC - CRÉDITOS A CLIENTES) */}
          {activeTab === 'receivables' && (
            <div className="space-y-5">
              {/* Top Clean Light Summary Card */}
              <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col md:flex-row items-start md:items-center justify-between gap-5">
                <div>
                  <h3 className="text-lg font-extrabold text-slate-900">Control de Créditos a Clientes (CxC)</h3>
                  <p className="text-xs text-slate-500 mt-1">Saldos activos acumulados por ventas a crédito. Registre cobros para abonar las deudas.</p>
                </div>
                <div className="flex items-center gap-5 shrink-0 bg-emerald-50/70 px-5 py-3.5 rounded-xl border border-emerald-200/70">
                  <div>
                    <span className="text-[10px] text-emerald-700 uppercase font-bold block">Deuda Total por Cobrar</span>
                    <span className="text-xl font-extrabold font-mono tabular-nums text-emerald-800">
                      {formatPrice(clients.reduce((sum, c) => sum + (c.debt || 0), 0))}
                    </span>
                  </div>
                  <div className="border-l border-emerald-200 pl-4">
                    <span className="text-[10px] text-emerald-700 uppercase font-bold block">Equivalente VES</span>
                    <span className="text-sm font-bold text-slate-800 font-mono tabular-nums">
                      {formatBs(toBolivares(clients.reduce((sum, c) => sum + (c.debt || 0), 0)))}
                    </span>
                  </div>
                </div>
              </div>

              {/* Table of Debtors */}
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-6 space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                  <div>
                    <h4 className="font-extrabold text-base text-slate-900">Clientes con Cartera de Crédito Activa</h4>
                    <p className="text-xs text-slate-400">Listado extraído automáticamente del módulo CRM</p>
                  </div>
                  <span className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-100 px-3 py-1 rounded-lg">
                    {clients.filter(c => (c.debt || 0) > 0).length} clientes con saldo
                  </span>
                </div>

                {clients.filter(c => (c.debt || 0) > 0).length === 0 ? (
                  <div className="text-center py-16 text-slate-400 text-xs">
                    🎉 Excelente: No existen clientes con saldo deudor o crédito pendiente por cobrar.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-100 text-[10px] text-slate-400 font-extrabold uppercase">
                          <th className="pb-3">Cliente (CRM)</th>
                          <th className="pb-3">Cédula / RIF</th>
                          <th className="pb-3">Teléfono</th>
                          <th className="pb-3 text-right">Monto Deuda ({currencySymbol} {activeCurrency})</th>
                          <th className="pb-3 text-right">Monto Deuda (Bs)</th>
                          <th className="pb-3 text-center">Acción</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-50">
                        {clients.filter(c => (c.debt || 0) > 0).map(client => (
                          <tr key={client.id} className="hover:bg-slate-50/80 transition-colors">
                            <td className="py-3.5 font-extrabold text-slate-900 flex items-center gap-2">
                              <span className="w-8 h-8 rounded-full bg-emerald-100 text-emerald-800 font-black flex items-center justify-center text-xs">
                                {client.name.substring(0, 2).toUpperCase()}
                              </span>
                              <span>{client.name}</span>
                            </td>
                            <td className="py-3.5 font-mono text-slate-600 font-bold">{client.cedula || 'N/A'}</td>
                            <td className="py-3.5 text-slate-600">{client.phone || 'N/A'}</td>
                            <td className="py-3.5 font-black text-rose-600 text-right text-sm">
                              {formatPrice(client.debt || 0)}
                            </td>
                            <td className="py-3.5 font-bold font-mono text-slate-500 text-right">
                              {formatBs(toBolivares(client.debt || 0))}
                            </td>
                            <td className="py-3.5 text-center">
                              <button
                                onClick={() => {
                                  setSelectedDebtClientId(client.id);
                                  setFormData({
                                    type: 'income',
                                    category: 'Cobro de Crédito',
                                    amount: client.debt || 0,
                                    description: `Abono/Pago de crédito de ${client.name} (CI: ${client.cedula || 'N/A'})`,
                                    timestamp: new Date().toISOString().substring(0, 16),
                                    isFiscal: false,
                                    fiscalInvoice: '',
                                    taxRate: 16,
                                    taxAmount: 0,
                                    withholdingRate: 0,
                                    withholdingAmount: 0,
                                    paymentMethod: 'cash'
                                  });
                                  setIsAddingEntry(true);
                                }}
                                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-extrabold text-[11px] shadow-md transition-all cursor-pointer"
                              >
                                💰 Registrar Cobro
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB: ACCOUNTS PAYABLE (CUENTAS POR PAGAR) */}
          {activeTab === 'payable' && (
            <div className="space-y-5">
              {/* Tab Header */}
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-6 rounded-2xl border border-slate-200/80 shadow-2xs">
                <div>
                  <h3 className="text-base sm:text-lg font-extrabold text-slate-900">Cuentas por Pagar a Proveedores</h3>
                  <p className="text-xs text-slate-500 mt-0.5">Control de pasivos, facturas a crédito de proveedores y fechas de vencimiento.</p>
                </div>
                <button
                  onClick={() => setIsAddingBill(true)}
                  className="flex items-center gap-2 px-4 py-2.5 btn-brand rounded-xl font-bold text-xs cursor-pointer"
                >
                  <PlusCircle size={14} />
                  Registrar Cuenta por Pagar
                </button>
              </div>

              {/* Sub-KPIs Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-2xs flex items-center gap-4">
                  <div className="p-3 bg-rose-50 text-rose-600 rounded-xl">
                    <TrendingDown size={20} />
                  </div>
                  <div>
                    <span className="text-[10px] uppercase tracking-wider text-slate-400 font-bold block">Deuda Pendiente Total</span>
                    <span className="text-xl font-extrabold font-mono tabular-nums text-slate-900">{formatPrice(stats.totalPendingPayable)}</span>
                    <span className="text-[10px] text-slate-400 font-mono tabular-nums block">{formatBs(toBolivares(stats.totalPendingPayable))}</span>
                  </div>
                </div>

                <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-2xs flex items-center gap-4">
                  <div className="p-3 bg-amber-50 text-amber-600 rounded-xl">
                    <Clock size={20} />
                  </div>
                  <div>
                    <span className="text-[10px] uppercase tracking-wider text-slate-400 font-bold block">Facturas Pendientes</span>
                    <span className="text-xl font-extrabold font-mono tabular-nums text-slate-900">
                      {supplierBills.filter(b => b.status === 'pending').length} facturas
                    </span>
                    <span className="text-[10px] text-slate-400 block">Por liquidar con caja chica o bancos</span>
                  </div>
                </div>

                <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-2xs flex items-center gap-4">
                  <div className="p-3 bg-rose-50 text-rose-600 rounded-xl">
                    <AlertCircle size={20} />
                  </div>
                  <div>
                    <span className="text-[10px] uppercase tracking-wider text-slate-400 font-bold block">Facturas Vencidas</span>
                    <span className="text-xl font-extrabold font-mono tabular-nums text-rose-600">
                      {supplierBills.filter(b => b.status === 'pending' && new Date(b.dueDate + 'T23:59:59') < new Date()).length} facturas
                    </span>
                    <span className="text-[10px] text-slate-400 block">Excedieron la fecha límite de pago</span>
                  </div>
                </div>
              </div>

              {/* Bills List Card */}
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-6">
                {supplierBills.length === 0 ? (
                  <div className="text-center py-16 bg-slate-50 rounded-2xl border border-dashed border-slate-200">
                    <Inbox size={40} className="mx-auto text-slate-300 mb-3" />
                    <p className="text-sm font-bold text-slate-600">No hay cuentas por pagar registradas</p>
                    <p className="text-xs text-slate-400 mt-0.5">Las facturas que adquieras a crédito con proveedores aparecerán aquí.</p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-100 text-[10px] font-black uppercase tracking-widest text-slate-400">
                          <th className="pb-4 font-bold">Proveedor / Detalle</th>
                          <th className="pb-4 font-bold">Categoría</th>
                          <th className="pb-4 font-bold">Vencimiento</th>
                          <th className="pb-4 font-bold">Impuestos (IVA)</th>
                          <th className="pb-4 font-bold">Estatus</th>
                          <th className="pb-4 font-bold text-right">Monto</th>
                          <th className="pb-4 font-bold text-center">Acciones de Pago</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs font-medium">
                        {supplierBills.map((bill) => {
                          const isPending = bill.status === 'pending';
                          const isOverdue = isPending && new Date(bill.dueDate + 'T23:59:59') < new Date();
                          
                          // Days remaining
                          let daysText = '';
                          if (isPending) {
                            const diffTime = new Date(bill.dueDate + 'T23:59:59').getTime() - new Date().getTime();
                            const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
                            if (diffDays < 0) {
                              daysText = `Vencida por ${Math.abs(diffDays)} días`;
                            } else if (diffDays === 0) {
                              daysText = 'Vence hoy';
                            } else {
                              daysText = `Vence en ${diffDays} días`;
                            }
                          }

                          return (
                            <tr key={bill.id} className={`hover:bg-slate-50/50 transition-colors ${isOverdue ? 'bg-rose-50/20' : ''}`}>
                              {/* Supplier / Details */}
                              <td className="py-4">
                                <span className="font-black text-slate-900 block text-sm">{bill.supplierName}</span>
                                <span className="text-slate-400 text-[11px] block mt-0.5">{bill.description}</span>
                              </td>

                              {/* Category */}
                              <td className="py-4">
                                <span className="px-2.5 py-1 bg-slate-100 text-slate-700 rounded-full font-bold text-[9px] uppercase">
                                  {bill.category}
                                </span>
                              </td>

                              {/* Due Date */}
                              <td className="py-4">
                                <span className="font-semibold block">{new Date(bill.dueDate + 'T12:00:00').toLocaleDateString([], { dateStyle: 'medium' })}</span>
                                {isPending ? (
                                  <span className={`text-[10px] font-bold block mt-0.5 ${isOverdue ? 'text-rose-600 font-black' : 'text-slate-400'}`}>
                                    {daysText}
                                  </span>
                                ) : (
                                  <span className="text-[10px] text-emerald-600 font-bold block mt-0.5">
                                    Pagada el {new Date(bill.paidAt!).toLocaleDateString()}
                                  </span>
                                )}
                              </td>

                              {/* Fiscal status */}
                              <td className="py-4">
                                {bill.isFiscal ? (
                                  <div className="space-y-0.5">
                                    <span className="inline-block text-[9px] bg-slate-900 text-white font-mono px-1.5 py-0.5 rounded uppercase font-black">
                                      FACTURA FISCAL
                                    </span>
                                    <span className="text-[10px] text-slate-400 font-mono block">
                                      {bill.fiscalInvoice || 'Sin número'}
                                    </span>
                                  </div>
                                ) : (
                                  <span className="text-slate-400 text-[10px] font-bold">Nota de Entrega</span>
                                )}
                              </td>

                              {/* Status */}
                              <td className="py-4">
                                {isPending ? (
                                  <span className={`inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full ${isOverdue ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800'}`}>
                                    <span className={`w-1.5 h-1.5 rounded-full ${isOverdue ? 'bg-red-600' : 'bg-amber-500'}`} />
                                    {isOverdue ? 'Vencido' : 'Por Pagar'}
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800">
                                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                    Saldado
                                  </span>
                                )}
                              </td>

                              {/* Amount */}
                              <td className="py-4 text-right">
                                <span className="font-black text-sm text-slate-950 block">{formatPrice(bill.amount)}</span>
                                <span className="text-[10px] text-slate-400 font-mono font-bold block">{formatBs(toBolivares(bill.amount))}</span>
                              </td>

                              {/* Action - Inline payment choice */}
                              <td className="py-4">
                                <div className="flex items-center justify-center gap-2">
                                  {isPending ? (
                                    payingBillId === bill.id ? (
                                      <div className="bg-slate-50 border border-slate-200 p-2 rounded-xl flex items-center gap-2 shadow-sm">
                                        <select
                                          value={payBillMethod}
                                          onChange={e => setPayBillMethod(e.target.value)}
                                          className="bg-white border border-slate-200 text-[11px] font-bold rounded px-1.5 py-1 cursor-pointer"
                                        >
                                          <option value="cash">💵 Efectivo {activeCurrency}</option>
                                          <option value="pagomovil">📱 Pago Móvil (Bs)</option>
                                          <option value="zelle">📧 Zelle</option>
                                          <option value="card">💳 Punto / Tarjeta (Bs)</option>
                                          <option value="bank_transfer">🏦 Transferencia Bancaria</option>
                                          <option value="efectivo_bs">🇻🇪 Efectivo Bs.</option>
                                          <option value="pesos_cop">🇨🇴 Pesos Colombianos (COP)</option>
                                        </select>
                                        <button
                                          onClick={() => handlePayBill(bill, payBillMethod)}
                                          className="px-2 py-1 bg-emerald-600 text-white rounded font-bold text-[10px] hover:bg-emerald-700 transition-colors cursor-pointer"
                                        >
                                          Pagar
                                        </button>
                                        <button
                                          onClick={() => setPayingBillId(null)}
                                          className="text-slate-400 hover:text-slate-600 text-[10px] font-bold"
                                        >
                                          X
                                        </button>
                                      </div>
                                    ) : (
                                      <button
                                        onClick={() => {
                                          setPayingBillId(bill.id!);
                                          setPayBillMethod('cash');
                                        }}
                                        className="px-3 py-1.5 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 rounded-lg text-[10px] font-extrabold transition-all cursor-pointer"
                                      >
                                        Liquidar Deuda
                                      </button>
                                    )
                                  ) : (
                                    <div className="text-slate-400 text-[11px] italic flex items-center gap-1.5">
                                      <CheckCircle2 size={12} className="text-emerald-500" />
                                      {bill.paymentMethod === 'cash' ? '💵 Efectivo' : bill.paymentMethod === 'pagomovil' ? '📱 PMóvil' : bill.paymentMethod === 'zelle' ? '📧 Zelle' : bill.paymentMethod === 'pesos_cop' ? '🇨🇴 COP' : '💳 Banco'}
                                    </div>
                                  )}

                                  <button
                                    onClick={() => handleDeleteBill(bill.id!)}
                                    className="p-1.5 text-rose-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-all cursor-pointer"
                                    title="Eliminar Cuenta"
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB: CUENTAS Y BANCOS / TESORERÍA REAL Y TRANSFERENCIAS */}
          {activeTab === 'accounts' && (
            <FinanceAccountsSection
              computedAccounts={treasurySummary.computedAccounts}
              totalLiquidBalance={treasurySummary.totalLiquidBalance}
              unassignedNet={treasurySummary.unassignedNet}
              unassignedCount={treasurySummary.unassignedEntries.length}
              transfers={accountTransfers}
              totalReceivables={clients.reduce((sum, c) => sum + (c.debt || 0), 0)}
              receivablesCount={clients.filter(c => (c.debt || 0) > 0).length}
              totalPayables={supplierBills.filter(b => b.status === 'pending').reduce((sum, b) => sum + b.amount, 0)}
              payablesCount={supplierBills.filter(b => b.status === 'pending').length}
              onNavigateTab={(tab) => setActiveTab(tab)}
            />
          )}

          {/* TAB: CALENDARIO DE PAGOS & FLUJO DE CAJA */}
          {activeTab === 'cashflow' && (
            <CashFlowCalendarModule
              treasurySummary={treasurySummary}
              financeAccounts={financeAccounts}
              clients={clients}
              sessions={sessions}
              supplierBills={supplierBills}
              allEntries={allEntries}
              settings={settings}
              exchangeRate={exchangeRate}
              formatPrice={formatPrice}
              formatBs={formatBs}
              toBolivares={toBolivares}
              onNavigateTab={(tab) => setActiveTab(tab)}
            />
          )}

          {/* TAB 3: FISCAL & TAXES (CONTROL FISCAL) */}
          {activeTab === 'fiscal' && (
            <div className="space-y-5 min-w-0 w-full">
              {/* Informative alert about Venezuelan fiscal obligations */}
              <div className="p-5 bg-white border border-slate-200/80 rounded-2xl shadow-2xs text-xs text-slate-600 leading-relaxed flex gap-3">
                <div className="w-9 h-9 rounded-xl bg-brand-soft text-brand flex items-center justify-center shrink-0">
                  <FileText size={18} />
                </div>
                <div>
                  <h4 className="font-extrabold text-slate-900 mb-1">Declaración de Impuestos y Cumplimiento SENIAT</h4>
                  <p>
                    Este módulo consolida el Débito Fiscal del Impuesto al Valor Agregado (IVA) acumulado por ventas, restando el Crédito Fiscal justificado por egresos válidos de insumos o servicios con facturas de proveedores fiscales. También registra la estimación del IGTF (3% sobre divisas en efectivo).
                  </p>
                </div>
              </div>

              {/* Fiscal Stats Board (100% synced with Libro de Ventas, Libro de Compras & Forma 30) */}
              {(() => {
                const kpiDebitoUSD = seniatSummary ? seniatSummary.ivaDebitoUSD : currentMonthTaxStats.ivaDebitoUSD;
                const kpiDebitoBs = seniatSummary ? seniatSummary.ivaDebitoBs : toBolivares(currentMonthTaxStats.ivaDebitoUSD);
                const kpiCreditoUSD = seniatSummary ? seniatSummary.ivaCreditoUSD : currentMonthTaxStats.ivaCreditoUSD;
                const kpiCreditoBs = seniatSummary ? seniatSummary.ivaCreditoBs : toBolivares(currentMonthTaxStats.ivaCreditoUSD);
                const kpiIgtfUSD = seniatSummary ? seniatSummary.igtfUSD : currentMonthTaxStats.igtfUSD;
                const kpiRetUSD = seniatSummary ? seniatSummary.retencionesUSD : currentMonthTaxStats.retencionesUSD;
                const kpiTotalRetIgtfUSD = kpiRetUSD + kpiIgtfUSD;
                const kpiTotalRetIgtfBs = seniatSummary
                  ? seniatSummary.retencionesBs + seniatSummary.igtfBs
                  : toBolivares(kpiTotalRetIgtfUSD);
                const periodTag = seniatSummary?.periodLabel || currentMonthTaxStats.periodLabel;

                return (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {/* VAT Debit */}
                    <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col justify-between">
                      <div>
                        <span className="text-[10px] uppercase tracking-wider text-slate-400 font-bold block">
                          Débito Fiscal Recaudado (IVA) · {periodTag}
                        </span>
                        <div className="text-2xl font-extrabold font-mono tabular-nums text-rose-600 mt-1.5">{formatPrice(kpiDebitoUSD)}</div>
                        <div className="text-xs text-slate-400 font-mono tabular-nums font-bold mt-1">
                          {formatBs(kpiDebitoBs)}
                        </div>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-3 leading-normal">IVA cobrado en ventas fiscales del período seleccionado (Casilla 42 Forma 30).</p>
                    </div>

                    {/* VAT Credit */}
                    <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col justify-between">
                      <div>
                        <span className="text-[10px] uppercase tracking-wider text-slate-400 font-bold block">
                          Crédito Fiscal Deducible (IVA) · {periodTag}
                        </span>
                        <div className="text-2xl font-extrabold font-mono tabular-nums text-emerald-600 mt-1.5">{formatPrice(kpiCreditoUSD)}</div>
                        <div className="text-xs text-slate-400 font-mono tabular-nums font-bold mt-1">
                          {formatBs(kpiCreditoBs)}
                        </div>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-3 leading-normal">IVA deducible de compras y CxP fiscales del período (Casilla 51 Forma 30).</p>
                    </div>

                    {/* Estimated IGTF + Withholdings */}
                    <div className="bg-indigo-50/70 p-5 rounded-2xl border border-indigo-200/70 shadow-2xs flex flex-col justify-between">
                      <div>
                        <span className="text-[10px] uppercase tracking-wider text-indigo-700 font-bold block">
                          Retenciones &amp; IGTF 3% · {periodTag}
                        </span>
                        <div className="text-2xl font-extrabold font-mono tabular-nums text-indigo-900 mt-1.5">
                          {formatPrice(kpiTotalRetIgtfUSD)}
                        </div>
                        <div className="text-xs text-indigo-600 font-mono tabular-nums mt-1">
                          {formatBs(kpiTotalRetIgtfBs)}
                        </div>
                      </div>
                      <div className="mt-3 pt-3 border-t border-indigo-200/70 text-[11px] font-mono tabular-nums flex justify-between text-indigo-700">
                        <span>ISLR: {formatPrice(kpiRetUSD)}</span>
                        <span>IGTF 3%: {formatPrice(kpiIgtfUSD)}</span>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Módulo Completo SENIAT & Valery Profesional (6 Subpestañas) */}
              <SeniatFiscalModule
                allEntries={allEntries}
                manualEntries={manualEntries}
                supplierBills={supplierBills}
                settings={settings}
                exchangeRate={exchangeRate}
                activeCurrency={activeCurrency}
                formatPrice={formatPrice}
                formatBs={formatBs}
                toBolivares={toBolivares}
                onSelectEntryDetail={(entry) => setSelectedDetailEntry(entry)}
                onFiscalSummaryChange={setSeniatSummary}
              />
            </div>
          )}

          {/* TAB 4: PROFIT AND LOSS (PL) REPORT */}
          {activeTab === 'pl' && (
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-6 space-y-6">
              {/* Report Header */}
              <div className="flex justify-between items-center pb-5 border-b border-slate-100">
                <div>
                  <h3 className="text-base sm:text-lg font-extrabold text-slate-900">Estado de Resultados Proyectado (P&L)</h3>
                  <p className="text-xs text-slate-500">Balance condensado de ingresos y costos operacionales para auditoría contable.</p>
                </div>
                <div className="bg-slate-50 border border-slate-200/70 px-3.5 py-2 rounded-xl text-xs font-mono font-bold text-slate-600">
                  Ejercicio: {new Date().toLocaleString([], { month: 'long', year: 'numeric' }).toUpperCase()}
                </div>
              </div>

              {/* Grid with breakdown of Income and Cost details */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* 1. INGRESOS OPERACIONALES */}
                <div className="space-y-4">
                  <h4 className="text-xs uppercase tracking-wider font-extrabold text-emerald-600 flex justify-between">
                    <span>1. Ingresos y Ventas</span>
                    <span>{activeCurrency}</span>
                  </h4>
                  
                  <div className="divide-y divide-slate-100 text-xs">
                    {/* POS Sales (automatic net of Nota de Crédito) */}
                    <div className="py-3 flex justify-between font-medium">
                      <span className="text-slate-600">Ventas de Salón y Delivery (Caja POS)</span>
                      <span className="font-bold font-mono tabular-nums text-slate-900">
                        {formatPrice(salesIncomes.filter(s => !s.isVoided).reduce((acc, s) => acc + s.amount, 0))}
                      </span>
                    </div>

                    {/* Manual Incomes (exclude Abonos and expense/waste reversals) */}
                    {(() => {
                      const validManualIncomes = manualEntries.filter(
                        e => e.type === 'income' && e.category !== 'Abono / Saldo a Favor Cliente' && !isExpenseReversalEntry(e)
                      );
                      if (validManualIncomes.length === 0) {
                        return (
                          <div className="py-3 flex justify-between font-medium text-slate-400 italic">
                            <span>Sin otros ingresos adicionales</span>
                            <span className="font-mono tabular-nums">{formatPrice(0)}</span>
                          </div>
                        );
                      }
                      return Array.from(new Set(validManualIncomes.map(e => e.category))).map(cat => {
                        const amount = validManualIncomes.filter(e => e.category === cat).reduce((acc, e) => acc + (Number(e.amount) || 0), 0);
                        return (
                          <div key={cat} className="py-3 flex justify-between font-medium">
                            <span className="text-slate-600">{cat}</span>
                            <span className="font-bold font-mono tabular-nums text-slate-900">{formatPrice(amount)}</span>
                          </div>
                        );
                      });
                    })()}

                    <div className="py-3.5 flex justify-between font-extrabold text-sm text-emerald-700 bg-emerald-50/60 px-3 rounded-xl mt-2 font-mono tabular-nums">
                      <span className="font-sans">Ingresos Totales Brutos</span>
                      <span>{formatPrice(stats.totalIncomes)}</span>
                    </div>
                  </div>
                </div>

                {/* 2. EGRESOS Y COSTO DE PRODUCCION */}
                <div className="space-y-4">
                  <h4 className="text-xs uppercase tracking-wider font-extrabold text-rose-500 flex justify-between">
                    <span>2. Costos de Venta y Egresos</span>
                    <span>{activeCurrency}</span>
                  </h4>
                  
                  <div className="divide-y divide-slate-100 text-xs">
                    {/* Simulated Food cost if applicable */}
                    {stats.simulatedFoodCost > 0 && (
                      <div className="py-3 flex justify-between font-medium">
                        <span className="text-slate-600">Costo Estimado de Alimentos (Simulación: {foodCostPercent}%)</span>
                        <span className="font-bold font-mono tabular-nums text-slate-900">{formatPrice(stats.simulatedFoodCost)}</span>
                      </div>
                    )}

                    {/* Manual Expenses by Category (net of waste/expense reversals, excluding sales Nota de Crédito) */}
                    {(() => {
                      const expenseMap: Record<string, number> = {};
                      manualEntries.forEach(e => {
                        const isSalesRev = Boolean(e.reversedTransactionId || (e.reversedEntryId && e.reversedEntryId.startsWith('sale-')));
                        if (isExpenseReversalEntry(e)) {
                          const origCat = getReversedExpenseCategory(e);
                          expenseMap[origCat] = (expenseMap[origCat] || 0) - Math.abs(Number(e.amount) || 0);
                        } else if (e.type === 'expense' && !isSalesRev) {
                          expenseMap[e.category] = (expenseMap[e.category] || 0) + (Number(e.amount) || 0);
                        }
                      });
                      const rows = Object.entries(expenseMap).filter(([, amt]) => amt > 0.005);
                      if (rows.length === 0 && stats.simulatedFoodCost === 0) {
                        return (
                          <div className="py-3 flex justify-between font-medium text-slate-400 italic">
                            <span>Sin gastos registrados</span>
                            <span className="font-mono tabular-nums">{formatPrice(0)}</span>
                          </div>
                        );
                      }
                      return rows.map(([cat, amount]) => (
                        <div key={cat} className="py-3 flex justify-between font-medium">
                          <span className="text-slate-600">{cat}</span>
                          <span className="font-bold font-mono tabular-nums text-slate-900">{formatPrice(amount)}</span>
                        </div>
                      ));
                    })()}

                    <div className="py-3.5 flex justify-between font-extrabold text-sm text-rose-700 bg-rose-50/60 px-3 rounded-xl mt-2 font-mono tabular-nums">
                      <span className="font-sans">Egresos Totales Operativos</span>
                      <span>{formatPrice(stats.totalExpenses)}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Profit Bottom line summary (Clean light emerald tinted enterprise card) */}
              <div className={`p-6 rounded-2xl border flex flex-col sm:flex-row justify-between items-start sm:items-center gap-5 ${
                stats.netProfit >= 0
                  ? 'bg-emerald-50/70 border-emerald-200/80'
                  : 'bg-rose-50/70 border-rose-200/80'
              }`}>
                <div>
                  <h4 className={`text-xs uppercase tracking-wider font-extrabold ${stats.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                    Resultado Neto Consolidado del Ejercicio
                  </h4>
                  <div className={`text-2xl sm:text-3xl font-extrabold font-mono tabular-nums mt-1 ${stats.netProfit >= 0 ? 'text-emerald-900' : 'text-rose-900'}`}>
                    {formatPrice(stats.netProfit)}
                  </div>
                  <p className="text-xs text-slate-600 font-mono tabular-nums mt-1">
                    Equivalente en Bolívares: {formatBs(toBolivares(stats.netProfit))}
                  </p>
                </div>
                <div className="bg-white border border-slate-200/80 px-5 py-3.5 rounded-xl flex flex-col items-center shrink-0 shadow-2xs">
                  <span className="text-[10px] text-slate-400 uppercase tracking-wider font-bold">Margen Operacional</span>
                  <span className={`text-2xl font-extrabold font-mono tabular-nums mt-0.5 ${stats.netProfit >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                    {stats.netMargin.toFixed(1)}%
                  </span>
                </div>
              </div>
            </div>
          )}
        </motion.div>
      </AnimatePresence>
        </>
      )}

      {/* CREATE SUPPLIER BILL INLINE VIEW */}
      {isAddingBill && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-5 max-w-2xl mx-auto w-full"
        >
          <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setIsAddingBill(false)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold transition-colors cursor-pointer"
              >
                <ArrowLeft size={14} /> Volver
              </button>
              <div>
                <h3 className="text-base sm:text-lg font-extrabold text-slate-900">
                  📦 Nueva Factura por Pagar (Proveedor)
                </h3>
                <p className="text-xs text-slate-400">
                  Registre un pasivo o compromiso de pago a crédito con un proveedor.
                </p>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6">

              <form onSubmit={handleSubmitBill} className="space-y-4">
                {/* Supplier Name */}
                <div>
                  <label className="text-[10px] font-black uppercase text-slate-400 block mb-1">Nombre del Proveedor</label>
                  <input 
                    type="text" 
                    required
                    value={billFormData.supplierName}
                    onChange={e => setBillFormData(prev => ({ ...prev, supplierName: e.target.value }))}
                    placeholder="Ej. Distribuidora Polar, Carnes El Corral, etc."
                    className="px-3 py-2.5 w-full bg-slate-50 border border-slate-100 rounded-xl text-xs outline-none focus:border-black font-semibold text-slate-800"
                  />
                </div>

                {/* Amount and Due Date */}
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-[10px] font-black uppercase text-slate-400 block mb-1">Monto de la Deuda ({currencySymbol} {activeCurrency})</label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-slate-400 text-xs">{currencySymbol}</span>
                      <NumericInput 
                        step="0.01"
                        required
                        value={billFormData.amount || ''}
                        onChange={e => setBillFormData(prev => ({ ...prev, amount: Number(e.target.value) }))}
                        placeholder="0.00"
                        className="pl-8 pr-3 py-2.5 w-full bg-slate-50 border border-slate-100 rounded-xl text-xs outline-none focus:border-black font-bold font-mono text-slate-800"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-[10px] font-black uppercase text-slate-400 block mb-1">Fecha de Vencimiento</label>
                    <input 
                      type="date" 
                      required
                      value={billFormData.dueDate}
                      onChange={e => setBillFormData(prev => ({ ...prev, dueDate: e.target.value }))}
                      className="px-3 py-2.5 w-full bg-slate-50 border border-slate-100 rounded-xl text-xs outline-none focus:border-black font-semibold text-slate-600 cursor-pointer"
                    />
                  </div>
                </div>

                {/* Category selection */}
                <div>
                  <label className="text-[10px] font-black uppercase text-slate-400 block mb-1">Categoría del Gasto</label>
                  <select
                    value={billFormData.category}
                    onChange={e => setBillFormData(prev => ({ ...prev, category: e.target.value }))}
                    className="px-3 py-2.5 w-full bg-slate-50 border border-slate-100 rounded-xl text-xs outline-none focus:border-black font-bold cursor-pointer text-slate-700"
                  >
                    <option value="Insumos">Insumos e Ingredientes (Alimentos/Bebidas)</option>
                    <option value="Servicios">Servicios Públicos o Logística</option>
                    <option value="Alquiler">Alquiler / Mantenimiento</option>
                    <option value="Marketing">Marketing / Publicidad</option>
                    <option value="Otros Egresos">Otros Egresos Administrativos</option>
                  </select>
                </div>

                {/* Description */}
                <div>
                  <label className="text-[10px] font-black uppercase text-slate-400 block mb-1">Detalle / Concepto</label>
                  <input 
                    type="text" 
                    required
                    value={billFormData.description}
                    onChange={e => setBillFormData(prev => ({ ...prev, description: e.target.value }))}
                    placeholder="Ej. Compra de 50kg de carne regulada a crédito"
                    className="px-3 py-2.5 w-full bg-slate-50 border border-slate-100 rounded-xl text-xs outline-none focus:border-black font-semibold text-slate-800"
                  />
                </div>

                {/* Fiscal Toggle */}
                <div className="p-4 bg-slate-50 rounded-2xl space-y-3">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input 
                      type="checkbox" 
                      checked={billFormData.isFiscal}
                      onChange={e => setBillFormData(prev => ({ ...prev, isFiscal: e.target.checked }))}
                      className="w-4 h-4 rounded text-black border-slate-200 border-2"
                    />
                    <span className="text-xs font-bold text-slate-700 select-none">🧾 Factura Fiscal Asociada (IVA Crédito Fiscal)</span>
                  </label>

                  {billFormData.isFiscal && (
                    <div className="pt-3 border-t border-slate-200">
                      <label className="text-[9px] font-black uppercase text-slate-400 block mb-0.5">Nro. de Factura / Control</label>
                      <input 
                        type="text" 
                        required={billFormData.isFiscal}
                        value={billFormData.fiscalInvoice || ''}
                        onChange={e => setBillFormData(prev => ({ ...prev, fiscalInvoice: e.target.value }))}
                        placeholder="F-004321"
                        className="px-2.5 py-1.5 w-full bg-white border border-slate-200 rounded-lg text-xs outline-none focus:border-black font-bold font-mono"
                      />
                    </div>
                  )}
                </div>

                {/* Form Buttons */}
                <div className="flex justify-end gap-2 pt-4">
                  <button 
                    type="button" 
                    onClick={() => setIsAddingBill(false)}
                    className="px-4 py-2 text-xs font-bold text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button 
                    type="submit"
                    className="px-6 py-2.5 btn-brand rounded-xl text-xs font-extrabold transition-all cursor-pointer"
                  >
                    Registrar Factura
                  </button>
                </div>
              </form>
          </div>
        </motion.div>
      )}

      {/* CREATE & EDIT MANUAL ENTRY INLINE VIEW */}
      {isAddingEntry && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-5 max-w-2xl mx-auto w-full"
        >
          <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setIsAddingEntry(false)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold transition-colors cursor-pointer"
              >
                <ArrowLeft size={14} /> Volver
              </button>
              <div>
                <h3 className="text-base sm:text-lg font-extrabold text-slate-900">
                  {editingEntry ? '✏️ Editar Registro Financiero' : '💰 Registrar Movimiento de Caja'}
                </h3>
                <p className="text-xs text-slate-400">
                  Ingrese los detalles del ingreso o egreso manual. Todos los impuestos se calculan automáticamente.
                </p>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6">

              <form onSubmit={handleSubmitEntry} className="space-y-4">
                {/* Type toggle */}
                <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-2xl">
                  <button
                    type="button"
                    onClick={() => setFormData(prev => ({ ...prev, type: 'expense', category: 'Insumos' }))}
                    className={`py-2 text-xs font-bold rounded-xl transition-all cursor-pointer ${
                      formData.type === 'expense' ? 'tab-brand-active' : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    🔴 Egreso / Gasto
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormData(prev => ({ ...prev, type: 'income', category: 'Otros Ingresos' }))}
                    className={`py-2 text-xs font-bold rounded-xl transition-all cursor-pointer ${
                      formData.type === 'income' ? 'tab-brand-active' : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    🟢 Ingreso Manual
                  </button>
                </div>

                {/* Amount */}
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-[10px] font-black uppercase text-slate-400 block mb-1">Monto ({currencySymbol} {activeCurrency})</label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-slate-400 text-xs">{currencySymbol}</span>
                      <NumericInput 
                        step="0.01"
                        name="amount"
                        required
                        value={formData.amount || ''}
                        onChange={handleFormChange}
                        placeholder="0.00"
                        className="pl-8 pr-3 py-2.5 w-full bg-slate-50 border border-slate-100 rounded-xl text-xs outline-none focus:border-black font-bold font-mono"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-[10px] font-black uppercase text-slate-400 block mb-1">Monto Equivalente (VES)</label>
                    <input 
                      type="text" 
                      disabled
                      value={formData.amount ? formatBs(toBolivares(formData.amount)) : 'Bs. 0.00'}
                      className="px-3 py-2.5 w-full bg-slate-100 border border-transparent rounded-xl text-xs font-bold font-mono text-slate-500"
                    />
                  </div>
                </div>

                {/* Category Selection */}
                <div>
                  <label className="text-[10px] font-black uppercase text-slate-400 block mb-1">Categoría</label>
                  <select
                    name="category"
                    value={formData.category}
                    onChange={handleFormChange}
                    className="px-3 py-2.5 w-full bg-slate-50 border border-slate-100 rounded-xl text-xs outline-none focus:border-black font-bold cursor-pointer text-slate-700"
                  >
                    {formData.type === 'expense' ? (
                      <>
                        <option value="Insumos">Insumos e Ingredientes (Alimentos/Bebidas)</option>
                        <option value="Nómina">Nómina y Salarios del Personal</option>
                        <option value="Alquiler">Alquiler del Establecimiento</option>
                        <option value="Servicios">Servicios Públicos (Luz, Agua, Internet, Gas)</option>
                        <option value="Marketing">Marketing y Publicidad</option>
                        <option value="Impuestos">Impuestos / Tasas Municipales o SENIAT</option>
                        <option value="Otros Egresos">Otros Egresos Administrativos</option>
                      </>
                    ) : (
                      <>
                        <option value="Cobro de Crédito">Cobro de Crédito / Pago de Cliente</option>
                        <option value="Otros Ingresos">Otros Ingresos Varios</option>
                        <option value="Aporte de Capital">Aportes y Capital de Socios</option>
                        <option value="Eventos Especiales">Ingresos por Eventos Especiales</option>
                      </>
                    )}
                  </select>
                </div>

                {/* Conditional CRM client picker for debt collection */}
                {formData.type === 'income' && formData.category === 'Cobro de Crédito' && (
                  <div>
                    <label className="text-[10px] font-black uppercase text-slate-400 block mb-1">Seleccionar Cliente de Crédito *</label>
                    <select
                      value={selectedDebtClientId}
                      required
                      onChange={e => {
                        const cid = e.target.value;
                        setSelectedDebtClientId(cid);
                        const client = clients.find(c => c.id === cid);
                        if (client) {
                          setFormData(prev => ({
                            ...prev,
                            description: `Abono/Pago de crédito de ${client.name} (CI: ${client.cedula || 'N/A'})`,
                            amount: client.debt || 0
                          }));
                        }
                      }}
                      className="px-3 py-2.5 w-full bg-slate-50 border border-slate-100 rounded-xl text-xs outline-none focus:border-black font-bold cursor-pointer text-slate-700"
                    >
                      <option value="">-- Seleccionar de la lista --</option>
                      {clients.map(c => (
                        <option key={c.id} value={c.id}>
                          👤 {c.name} {c.cedula ? `(CI: ${c.cedula})` : ''} - Deuda actual: {formatPrice(c.debt || 0)}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Description */}
                <div>
                  <label className="text-[10px] font-black uppercase text-slate-400 block mb-1">Descripción / Concepto</label>
                  <input 
                    type="text" 
                    name="description"
                    required
                    value={formData.description}
                    onChange={handleFormChange}
                    placeholder="Ej. Pago de nómina quincenal o Compra de hortalizas"
                    className="px-3 py-2.5 w-full bg-slate-50 border border-slate-100 rounded-xl text-xs outline-none focus:border-black font-semibold text-slate-800"
                  />
                </div>

                {/* Date and Payment Method */}
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-[10px] font-black uppercase text-slate-400 block mb-1">Fecha</label>
                    <input 
                      type="datetime-local" 
                      name="timestamp"
                      required
                      value={formData.timestamp}
                      onChange={handleFormChange}
                      className="px-3 py-2.5 w-full bg-slate-50 border border-slate-100 rounded-xl text-xs outline-none focus:border-black font-semibold text-slate-600 cursor-pointer"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-black uppercase text-slate-400 block mb-1">Método de Pago</label>
                    <select 
                      name="paymentMethod"
                      value={formData.paymentMethod}
                      onChange={handleFormChange}
                      className="px-3 py-2.5 w-full bg-slate-50 border border-slate-100 rounded-xl text-xs outline-none focus:border-black font-bold cursor-pointer text-slate-700"
                    >
                      {enabledFinancePaymentMethods.map((m: any) => (
                        <option key={m.id} value={m.id}>
                          {getPaymentMethodText(m.id)}
                        </option>
                      ))}
                      {!enabledFinancePaymentMethods.some((m: any) => m.id === formData.paymentMethod || normalizeMethodCode(m.id) === normalizeMethodCode(formData.paymentMethod)) && (
                        <option value={formData.paymentMethod}>{getPaymentMethodText(formData.paymentMethod)}</option>
                      )}
                    </select>
                  </div>
                </div>

                {/* Target Treasury Account Selector */}
                {treasurySummary.computedAccounts.length > 0 && (
                  <div>
                    <label className="text-[10px] font-black uppercase text-slate-400 block mb-1">
                      Cuenta de Tesorería Afectada (opcional · auto por método)
                    </label>
                    <select
                      name="financeAccountId"
                      value={formData.financeAccountId || ''}
                      onChange={handleFormChange}
                      className="px-3 py-2.5 w-full bg-slate-50 border border-slate-100 rounded-xl text-xs outline-none focus:border-black font-bold cursor-pointer text-slate-700"
                    >
                      <option value="">
                        Automática según método ({findAccountForEntry(financeAccounts, { paymentMethod: formData.paymentMethod })?.name || 'Sin asignar'})
                      </option>
                      {treasurySummary.computedAccounts.map(acc => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name} — Saldo: {formatPrice(acc.realBalance)}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Fiscal Toggle */}
                <div className="p-4 bg-slate-50 rounded-2xl space-y-3">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input 
                      type="checkbox" 
                      name="isFiscal"
                      checked={formData.isFiscal}
                      onChange={handleFormChange}
                      className="w-4 h-4 rounded text-black border-slate-200 border-2"
                    />
                    <span className="text-xs font-bold text-slate-700 select-none">🧾 Movimiento justifica Factura Fiscal (SENIAT)</span>
                  </label>

                  {formData.isFiscal && (
                    <motion.div 
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      className="space-y-3 pt-3 border-t border-slate-200 overflow-hidden"
                    >
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="text-[9px] font-black uppercase text-slate-400 block mb-0.5">Nro. de Factura</label>
                          <input 
                            type="text" 
                            name="fiscalInvoice"
                            required={formData.isFiscal}
                            value={formData.fiscalInvoice}
                            onChange={handleFormChange}
                            placeholder="F-00123"
                            className="px-2.5 py-1.5 w-full bg-white border border-slate-200 rounded-lg text-xs outline-none focus:border-black font-bold font-mono"
                          />
                        </div>
                        <div>
                          <label className="text-[9px] font-black uppercase text-slate-400 block mb-0.5">Alícuota IVA (%)</label>
                          <select
                            name="taxRate"
                            value={formData.taxRate}
                            onChange={handleFormChange}
                            className="px-2.5 py-1.5 w-full bg-white border border-slate-200 rounded-lg text-xs outline-none focus:border-black font-bold cursor-pointer text-slate-700"
                          >
                            <option value="16">16% (General)</option>
                            <option value="8">8% (Reducido)</option>
                            <option value="0">Exento (0%)</option>
                          </select>
                        </div>
                      </div>

                      {formData.type === 'expense' && (
                        <div className="grid grid-cols-2 gap-3 pt-1">
                          <div>
                            <label className="text-[9px] font-black uppercase text-slate-400 block mb-0.5">Retención ISLR (%)</label>
                            <select
                              name="withholdingRate"
                              value={formData.withholdingRate}
                              onChange={handleFormChange}
                              className="px-2.5 py-1.5 w-full bg-white border border-slate-200 rounded-lg text-xs outline-none focus:border-black font-bold cursor-pointer text-slate-700"
                            >
                              <option value="0">Sin retención (0%)</option>
                              <option value="1">1% (Servicios Generales)</option>
                              <option value="2">2% (Honorarios Profesionales)</option>
                              <option value="3">3% (Arrendamiento)</option>
                            </select>
                          </div>
                          <div>
                            <label className="text-[9px] font-black uppercase text-slate-400 block mb-0.5">IVA Retenido Proyectado</label>
                            <input 
                              type="text" 
                              disabled
                              value={formData.withholdingAmount ? formatPrice(formData.withholdingAmount) : formatPrice(0)}
                              className="px-2.5 py-1.5 w-full bg-slate-100 border border-transparent rounded-lg text-xs font-bold font-mono text-slate-500"
                            />
                          </div>
                        </div>
                      )}

                      <div className="p-2.5 bg-indigo-50/50 rounded-xl text-[10px] text-indigo-900 flex justify-between font-semibold font-mono">
                        <span>IVA Calculado: {formatPrice(formData.taxAmount || 0)}</span>
                        {formData.type === 'expense' && formData.withholdingAmount ? (
                          <span>Monto Neto con Retención: {formatPrice(formData.amount + (formData.taxAmount || 0) - (formData.withholdingAmount || 0))}</span>
                        ) : null}
                      </div>
                    </motion.div>
                  )}
                </div>

                {/* Form Buttons */}
                <div className="flex justify-end gap-2 pt-4">
                  <button 
                    type="button" 
                    onClick={() => setIsAddingEntry(false)}
                    className="px-4 py-2 text-xs font-bold text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button 
                    type="submit"
                    className="px-6 py-2.5 btn-brand rounded-xl text-xs font-extrabold transition-all cursor-pointer"
                  >
                    {editingEntry ? 'Guardar Cambios' : 'Registrar'}
                  </button>
                </div>
              </form>
          </div>
        </motion.div>
      )}

      {/* TRANSACTION DETAIL TICKET INLINE VIEW */}
      {selectedDetailEntry && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-5 w-full"
        >
          <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => { setSelectedDetailEntry(null); setCurrentDetailOrders([]); }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold transition-colors cursor-pointer"
              >
                <ArrowLeft size={14} /> Volver a Finanzas
              </button>
              <div>
                <h3 className="text-base font-extrabold text-slate-900">Detalle del Ticket</h3>
                <p className="text-xs text-slate-400">{selectedDetailEntry.description}</p>
              </div>
            </div>
          </div>

          {/* Hidden Order Loader for Session Line Items */}
          {selectedDetailEntry.sessionId && (
            <div className="hidden">
              <RestaurantOrderDetails 
                sessionId={selectedDetailEntry.sessionId} 
                accountId={selectedDetailEntry.accountId || 'default'} 
                exchangeRate={exchangeRate} 
                onOrdersLoaded={(orders) => setCurrentDetailOrders(orders)}
              />
            </div>
          )}

          <div className="max-w-md mx-auto pb-8">
              <ThermalReceiptTicket
                data={{
                  id: selectedDetailEntry.id,
                  timestamp: selectedDetailEntry.timestamp,
                  customerName: selectedDetailEntry.clientName || (selectedDetailEntry.description.includes('Mesa') || selectedDetailEntry.description.includes('Pedido') ? selectedDetailEntry.description : undefined),
                  waiterName: (selectedDetailEntry as any).waiterName,
                  concept: selectedDetailEntry.description,
                  category: selectedDetailEntry.category,
                  items: currentDetailOrders.length > 0
                    ? currentDetailOrders.map(o => ({
                        name: o.itemName || o.menuItem?.name || 'Producto',
                        qty: o.quantity || 1,
                        price: o.price || 0,
                        note: o.note
                      }))
                    : [{
                        name: selectedDetailEntry.description || 'Consumo Registrado',
                        qty: 1,
                        price: selectedDetailEntry.amount
                      }],
                  subtotalAmount: selectedDetailEntry.amount,
                  totalAmount: selectedDetailEntry.amount,
                  paymentMethod: selectedDetailEntry.paymentMethod,
                  paymentCurrency: selectedDetailEntry.currency,
                  amountCOP: selectedDetailEntry.amountCOP,
                  copRateUsed: selectedDetailEntry.copRateUsed,
                  paymentReference: selectedDetailEntry.paymentReference,
                  isFiscal: selectedDetailEntry.isFiscal,
                  fiscalInvoice: selectedDetailEntry.fiscalInvoice,
                  taxAmount: selectedDetailEntry.taxAmount,
                  taxRate: selectedDetailEntry.taxRate
                }}
                settings={settings}
                exchangeRate={exchangeRate}
                showActions={true}
                onClose={() => {
                  setSelectedDetailEntry(null);
                  setCurrentDetailOrders([]);
                }}
              />
          </div>
        </motion.div>
      )}

      {/* EXPORTACIÓN CONTABLE INLINE VIEW */}
      {isExportModalOpen && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-5 max-w-2xl mx-auto w-full"
        >
          <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setIsExportModalOpen(false)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold transition-colors cursor-pointer"
              >
                <ArrowLeft size={14} /> Volver
              </button>
              <div>
                <span className="text-[10px] font-black uppercase tracking-widest text-emerald-600">
                  Centro de Reportes Contables
                </span>
                <h3 className="text-base sm:text-lg font-black text-slate-900">Exportación Contable Oficial</h3>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 space-y-6">
              <p className="text-xs text-slate-500">
                Genera el paquete de información financiera estructurado listo para tu firma contable o contador.
              </p>

              {/* Step 1: Format Selector (The 3 required formats) */}
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-800 block">
                  1. Formato de Salida Requerido:
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setExportFormat('excel')}
                    className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                      exportFormat === 'excel'
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-md shadow-emerald-600/20'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="font-extrabold text-xs flex items-center gap-1.5">
                      <span>📊 Excel (.csv)</span>
                    </div>
                    <div className={`text-[10px] mt-1 leading-tight ${exportFormat === 'excel' ? 'text-emerald-100' : 'text-slate-400'}`}>
                      Estructurado con tildes UTF-8, libro diario y resumen.
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setExportFormat('csv')}
                    className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                      exportFormat === 'csv'
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-md shadow-emerald-600/20'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="font-extrabold text-xs flex items-center gap-1.5">
                      <span>📑 CSV Técnico</span>
                    </div>
                    <div className={`text-[10px] mt-1 leading-tight ${exportFormat === 'csv' ? 'text-emerald-100' : 'text-slate-400'}`}>
                      Estandarizado para Profit, Galac, Saint, SAP u Odoo.
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setExportFormat('pdf')}
                    className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                      exportFormat === 'pdf'
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-md shadow-emerald-600/20'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="font-extrabold text-xs flex items-center gap-1.5">
                      <span>📄 PDF Contable</span>
                    </div>
                    <div className={`text-[10px] mt-1 leading-tight ${exportFormat === 'pdf' ? 'text-emerald-100' : 'text-slate-400'}`}>
                      Informe de auditoría imprimible con membrete y firmas.
                    </div>
                  </button>
                </div>
              </div>

              {/* Step 2: Period Selection */}
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-800 block">
                  2. Período Contable a Exportar:
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <button
                    type="button"
                    onClick={() => setExportPeriod('current_month')}
                    className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                      exportPeriod === 'current_month'
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    Mes Actual
                  </button>
                  <button
                    type="button"
                    onClick={() => setExportPeriod('last_month')}
                    className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                      exportPeriod === 'last_month'
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    Mes Anterior
                  </button>
                  <button
                    type="button"
                    onClick={() => setExportPeriod('current_quarter')}
                    className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                      exportPeriod === 'current_quarter'
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    Trimestre
                  </button>
                  <button
                    type="button"
                    onClick={() => setExportPeriod('custom')}
                    className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                      exportPeriod === 'custom'
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    Personalizado
                  </button>
                </div>

                {exportPeriod === 'custom' && (
                  <div className="grid grid-cols-2 gap-3 pt-2">
                    <div>
                      <label className="text-[10px] font-bold text-slate-500 block mb-1">Desde:</label>
                      <input
                        type="date"
                        value={exportStartDate}
                        onChange={(e) => setExportStartDate(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-bold border border-slate-200 rounded-xl bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-slate-500 block mb-1">Hasta:</label>
                      <input
                        type="date"
                        value={exportEndDate}
                        onChange={(e) => setExportEndDate(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-bold border border-slate-200 rounded-xl bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Step 3: Module Filter */}
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-800 block">
                  3. Alcance del Reporte:
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setExportModule('all')}
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                      exportModule === 'all'
                        ? 'bg-slate-100 text-slate-900 border-slate-400 font-extrabold'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-xs font-bold">📗 Libro Diario Completo</div>
                    <div className="text-[10px] text-slate-400 font-normal">Todos los ingresos y egresos registrados.</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setExportModule('fiscal')}
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                      exportModule === 'fiscal'
                        ? 'bg-slate-100 text-slate-900 border-slate-400 font-extrabold'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-xs font-bold">🏛️ Solo Movimientos Fiscales</div>
                    <div className="text-[10px] text-slate-400 font-normal">Facturas fiscales con IVA y retenciones.</div>
                  </button>
                </div>
              </div>

              {/* Live Summary Preview Box */}
              {(() => {
                const { start, end } = getExportDateRange();
                const filtered = allEntries.filter(entry => {
                  const entryDate = new Date(entry.timestamp);
                  if (entryDate < start || entryDate > end) return false;
                  if (exportModule === 'fiscal' && !entry.isFiscal) return false;
                  return true;
                });
                const ing = filtered.filter(e => e.type === 'income').reduce((sum, e) => sum + e.amount, 0);
                const egr = filtered.filter(e => e.type === 'expense').reduce((sum, e) => sum + e.amount, 0);

                return (
                  <div className="bg-slate-900 text-white rounded-2xl p-4 space-y-2 border border-slate-800">
                    <div className="flex justify-between items-center text-[10px] uppercase tracking-wider text-slate-400 font-black">
                      <span>Resumen de Cierre a Exportar</span>
                      <span className="text-emerald-400 font-bold">{filtered.length} Asientos Contables</span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 pt-1 border-t border-slate-800">
                      <div>
                        <span className="text-[9px] text-slate-400 block font-bold">Ingresos</span>
                        <span className="text-sm font-black text-emerald-400">{formatPrice(ing)}</span>
                      </div>
                      <div>
                        <span className="text-[9px] text-slate-400 block font-bold">Egresos</span>
                        <span className="text-sm font-black text-rose-400">{formatPrice(egr)}</span>
                      </div>
                      <div>
                        <span className="text-[9px] text-slate-400 block font-bold">Utilidad Neta</span>
                        <span className="text-sm font-black text-white">{formatPrice(ing - egr)}</span>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Action Buttons */}
              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsExportModalOpen(false)}
                  className="flex-1 py-3 rounded-2xl border border-slate-200 text-slate-700 font-bold text-xs hover:bg-slate-100 transition-all cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleRunAccountingExport();
                    if (exportFormat !== 'pdf') {
                      setIsExportModalOpen(false);
                    }
                  }}
                  className="flex-[2] py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs shadow-lg shadow-emerald-600/25 flex items-center justify-center gap-2 transition-all cursor-pointer"
                >
                  <Download size={16} />
                  <span>
                    {exportFormat === 'pdf' ? 'Vista Previa e Imprimir PDF' : `Descargar ${exportFormat === 'excel' ? 'Excel (.csv)' : 'CSV'}`}
                  </span>
                </button>
              </div>
          </div>
        </motion.div>
      )}

      {/* Floating Toast Notification */}
      {financeToast && (
        <div className="fixed top-5 right-5 z-[130] max-w-sm">
          <div
            className={`px-4 py-3 rounded-2xl shadow-xl border text-xs font-extrabold flex items-center gap-2.5 ${
              financeToast.type === 'success'
                ? 'bg-emerald-950 text-emerald-100 border-emerald-700'
                : financeToast.type === 'error'
                  ? 'bg-rose-950 text-rose-100 border-rose-700'
                  : 'bg-slate-900 text-white border-slate-700'
            }`}
          >
            <CheckCircle2 size={16} className="shrink-0" />
            <span className="flex-1">{financeToast.msg}</span>
            <button
              type="button"
              onClick={() => setFinanceToast(null)}
              className="p-0.5 rounded hover:bg-white/10 cursor-pointer"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {/* In-App Confirmation Modal (Replaces window.confirm) */}
      {financeConfirm && (
        <div className="fixed inset-0 z-[130] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  financeConfirm.tone === 'danger'
                    ? 'bg-rose-50 text-rose-600'
                    : 'bg-amber-50 text-amber-600'
                }`}
              >
                <AlertCircle size={20} />
              </div>
              <div>
                <h4 className="text-base font-extrabold text-slate-900">{financeConfirm.title}</h4>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">{financeConfirm.message}</p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isConfirmBusy}
                onClick={() => setFinanceConfirm(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 cursor-pointer disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isConfirmBusy}
                onClick={async () => {
                  setIsConfirmBusy(true);
                  try {
                    await financeConfirm.onConfirm();
                    setFinanceConfirm(null);
                  } finally {
                    setIsConfirmBusy(false);
                  }
                }}
                className={`px-4 py-2 rounded-xl text-white text-xs font-extrabold cursor-pointer disabled:opacity-50 ${
                  financeConfirm.tone === 'danger'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-amber-600 hover:bg-amber-700'
                }`}
              >
                {isConfirmBusy ? 'Procesando...' : financeConfirm.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Emitted Invoice Voiding / Nota de Crédito Modal */}
      {voidingInvoiceModal && (
        <div className="fixed inset-0 z-[130] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="inline-flex px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-extrabold uppercase tracking-wider">
                  Nota de Crédito Contable (Doc. 03)
                </span>
                <h4 className="text-base font-extrabold text-slate-900 mt-1.5">
                  Anular Factura {voidingInvoiceModal.entry.fiscalInvoice || voidingInvoiceModal.entry.id}
                </h4>
              </div>
              <button
                type="button"
                disabled={voidingInvoiceModal.isSubmitting}
                onClick={() => setVoidingInvoiceModal(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-500">Concepto:</span>
                <span className="font-bold text-slate-800 truncate max-w-[260px]">
                  {voidingInvoiceModal.entry.description}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Monto a Reversar:</span>
                <span className="font-mono font-extrabold text-rose-700">
                  {formatPrice(voidingInvoiceModal.entry.amount)} ({formatBs(toBolivares(voidingInvoiceModal.entry.amount))})
                </span>
              </div>
              <p className="text-[11px] text-slate-500 pt-1">
                Se emitirá un contra-asiento inmutable (Nota de Crédito), se ajustará el Libro de Ventas SENIAT y la tesorería, y se reintegrará el inventario descontado en Kardex.
              </p>
            </div>

            <div>
              <label className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 block mb-1.5">
                Motivo de la Anulación *
              </label>
              <input
                type="text"
                value={voidingInvoiceModal.reason}
                onChange={e =>
                  setVoidingInvoiceModal(prev => (prev ? { ...prev, reason: e.target.value } : null))
                }
                placeholder="Ej. Error de facturación, devolución del cliente, pedido duplicado..."
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 outline-none focus:border-slate-900"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={voidingInvoiceModal.isSubmitting}
                onClick={() => setVoidingInvoiceModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={voidingInvoiceModal.isSubmitting || !voidingInvoiceModal.reason.trim()}
                onClick={executeVoidSaleInvoice}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                {voidingInvoiceModal.isSubmitting ? 'Emitiendo Nota de Crédito...' : 'Emitir Nota de Crédito y Anular'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function RestaurantOrderDetails({ 
  sessionId, 
  accountId, 
  exchangeRate, 
  onOrdersLoaded 
}: { 
  sessionId: string; 
  accountId: string; 
  exchangeRate: number; 
  onOrdersLoaded?: (orders: any[]) => void; 
}) {
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, 'sessions', sessionId, 'accounts', accountId, 'orders'),
      (snap) => {
        const loadedOrders = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        setOrders(loadedOrders);
        setLoading(false);
        if (onOrdersLoaded) {
          onOrdersLoaded(loadedOrders);
        }
      },
      (err) => {
        console.error("Error loading orders in modal:", err);
        setLoading(false);
      }
    );
    return () => unsub();
  }, [sessionId, accountId]);

  if (loading) {
    return (
      <div className="flex justify-center py-6">
        <div className="w-6 h-6 border-2 border-black border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (orders.length === 0) {
    return (
      <p className="text-xs text-slate-400 italic text-center py-4">
        Sin productos registrados en esta orden.
      </p>
    );
  }

  return (
    <div className="bg-slate-50 rounded-2xl p-4 border border-slate-100 space-y-2.5">
      <h4 className="text-[10px] uppercase font-black tracking-widest text-slate-400 mb-1">
        Consumo Detallado del Cliente
      </h4>
      <div className="space-y-2">
        {orders.map((o) => (
          <div key={o.id} className="flex justify-between items-center text-xs pb-2 border-b border-slate-200/50 last:border-0 last:pb-0">
            <div>
              <span className="font-extrabold text-slate-900">{o.quantity}x</span>{' '}
              <span className="font-semibold text-slate-700">{o.itemName || o.menuItem?.name || 'Producto'}</span>
              {o.note && (
                <span className="block text-[10px] text-slate-400 italic font-normal">
                  Nota: {o.note}
                </span>
              )}
            </div>
            <div className="text-right">
              <span className="font-mono font-bold text-slate-900">
                ${((o.price || 0) * (o.quantity || 1)).toFixed(2)}
              </span>
              <span className="block text-[9px] text-slate-400">
                (${Number(o.price || 0).toFixed(2)} c/u)
              </span>
            </div>
          </div>
        ))}
      </div>
      
      <div className="pt-3 border-t border-slate-200 flex justify-between items-end">
        <div>
          <span className="text-[9px] text-slate-400 uppercase font-black block">Subtotal Consumo</span>
          <span className="text-base font-bold text-slate-900">
            ${orders.reduce((sum, o) => sum + ((o.price || 0) * (o.quantity || 1)), 0).toFixed(2)}
          </span>
        </div>
        <div className="text-right">
          <span className="text-[9px] text-slate-400 uppercase font-black block">Equivalente Bs.</span>
          <span className="text-xs font-bold text-slate-600">
            Bs. {(orders.reduce((sum, o) => sum + ((o.price || 0) * (o.quantity || 1)), 0) * exchangeRate).toFixed(2)}
          </span>
        </div>
      </div>
    </div>
  );
}
