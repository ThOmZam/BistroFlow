import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  collection, 
  onSnapshot, 
  query, 
  where, 
  doc, 
  updateDoc, 
  getDocs,
  addDoc,
  getDoc,
  deleteDoc,
  setDoc
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { logAction } from '../lib/logger';
import { sanitizeExternalHttpUrl, sanitizeReceiptHref } from '../lib/urlUtils';
import { inventoryService } from '../services/inventoryService';
import NumericInput from '../components/NumericInput';
import { 
  Check, 
  X, 
  DollarSign, 
  User, 
  MapPin, 
  Phone, 
  Truck,
  CreditCard, 
  Clock, 
  FileText,
  AlertCircle,
  CheckCircle2,
  Eye,
  Percent,
  TrendingUp,
  Inbox,
  AlertTriangle,
  ExternalLink,
  ShoppingBag,
  Key,
  Lock,
  Unlock,
  Receipt,
  ArrowLeft,
  PlusCircle,
  MinusCircle,
  Printer,
  Archive,
  RotateCcw,
  Calculator,
  ShieldCheck,
  Ticket,
  Copy,
  Upload,
  Info,
  Search,
  List,
  LayoutGrid
} from 'lucide-react';
import { useRestaurantData, DEFAULT_PAYMENT_METHODS } from '../hooks/useRestaurantData';
import { useCurrency } from '../context/CurrencyContext';
import CurrencySelector from '../components/CurrencySelector';
import ERPPageHeader from '../components/ERPPageHeader';
import ERPSubMenuTabs from '../components/ERPSubMenuTabs';
import { playClickSound, playCashSound, playSuccessSound, playErrorSound } from '../lib/audio';
import { printKitchenTicket } from '../lib/printer';
import { DivisaCashCalculator, VueltoDeliverySelector } from '../components/DivisaCashCalculator';
import {
  buildVueltoDetails,
  recordCrossCurrencyVuelto,
  redeemClientAbono,
  getChangeMethodLabel,
  type ChangeCurrency,
  type ChangeMethod,
  type VueltoDetails
} from '../lib/vueltoHelper';
import { findAccountsForMethod, isIgtfEligibleMethod, normalizeMethodCode } from '../lib/financeAccounts';
import { formatTableLabel } from '../lib/tableUtils';
import ThermalReceiptTicket, { ThermalReceiptData } from '../components/ThermalReceiptTicket';

const VE_PAGO_MOVIL_BANKS = [
  'Banesco (0134)',
  'Mercantil (0105)',
  'Banco de Venezuela (0102)',
  'BBVA Provincial (0108)',
  'Bancamiga (0172)',
  'BNC (0191)',
  'Banplus (0174)',
  'BFC Fondo Común (0151)',
  'Banco del Tesoro (0163)',
  'Banco Exterior (0115)',
  'Banco Plaza (0138)',
  'Banco Caroní (0128)',
  'Bicentenario (0175)',
  '100% Banco (0156)',
  'Otro'
];

export default function CajaView({ currentUser, onViewChange }: { currentUser?: any; onViewChange?: (view: string) => void }) {
  const { settings, tables, coupons, financeAccounts } = useRestaurantData();
  const { 
    activeCurrency, 
    setActiveCurrency, 
    rates, 
    currentRate, 
    currentRateBs, 
    currencySymbol,
    copRate,
    convert,
    toBolivares,
    toCOP,
    formatPrice,
    formatActive,
    formatBs,
    formatCOP,
    formatWithBs 
  } = useCurrency();
  const exchangeRate = Number(currentRateBs || settings?.exchangeRate || 874.73) || 874.73;

  const [activeSessions, setActiveSessions] = useState<any[]>([]);
  const [allCompletedSessions, setAllCompletedSessions] = useState<any[]>([]);
  const [deliveryFilter, setDeliveryFilter] = useState<'all' | 'ready' | 'pending' | 'completed'>('all');
  const [isLoading, setIsLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'validation' | 'tables' | 'delivery_pickup' | 'daily_accounts' | 'credits' | 'shifts'>('validation');
  const [dailySearch, setDailySearch] = useState('');
  const [dailyTypeFilter, setDailyTypeFilter] = useState<'all' | 'dinein' | 'delivery'>('all');
  const [dailyScope, setDailyScope] = useState<'today' | 'shift' | 'all'>('today');
  const [dailyViewMode, setDailyViewMode] = useState<'list' | 'cards'>('list');

  // Helper: check if a session is delivery or pickup
  const isDeliverySession = (s: any) => {
    return s.type === 'delivery' || 
           s.type === 'pickup' || 
           s.type === 'takeout' || 
           Boolean(s.deliveryType) || 
           s.tableId === 'delivery' || 
           s.tableId === 'pickup' || 
           (typeof s.tableId === 'string' && (s.tableId.startsWith('delivery') || s.tableId.startsWith('pickup')));
  };

  // CASH SHIFT STATES
  const [shiftsList, setShiftsList] = useState<any[]>([]);
  const [allTransactions, setAllTransactions] = useState<any[]>([]);

  // Open Shift Modal State
  const [isOpeningShiftModalOpen, setIsOpeningShiftModalOpen] = useState(false);
  const [isSubmittingShift, setIsSubmittingShift] = useState(false);
  const [openingShiftName, setOpeningShiftName] = useState('Turno Mañana');
  const [openingCashierName, setOpeningCashierName] = useState('');
  const [openingInitialCashUSD, setOpeningInitialCashUSD] = useState('50.00');
  const [openingInitialCashBs, setOpeningInitialCashBs] = useState('0.00');
  const [openingInitialCashCOP, setOpeningInitialCashCOP] = useState('0');
  const [openingNotes, setOpeningNotes] = useState('');

  // Advanced Cash Movement Modal State (Full Finance Form)
  const [isCashMovementModalOpen, setIsCashMovementModalOpen] = useState(false);
  const [isSubmittingMovement, setIsSubmittingMovement] = useState(false);
  const [movementType, setMovementType] = useState<'in' | 'out'>('out');
  const [movementCategory, setMovementCategory] = useState('Insumos');
  const [movementAmountUSD, setMovementAmountUSD] = useState('');
  const [movementAmountBs, setMovementAmountBs] = useState('');
  const [movementReason, setMovementReason] = useState('');
  const [movementPaymentMethod, setMovementPaymentMethod] = useState('cash');
  const [movementFinanceAccountId, setMovementFinanceAccountId] = useState('');
  const [movementIsFiscal, setMovementIsFiscal] = useState(false);
  const [movementFiscalInvoice, setMovementFiscalInvoice] = useState('');
  const [movementTaxRate, setMovementTaxRate] = useState<number>(16);
  const [movementWithholdingRate, setMovementWithholdingRate] = useState<number>(0);
  const [movementSelectedClientId, setMovementSelectedClientId] = useState('');
  const [clientsList, setClientsList] = useState<any[]>([]);

  // Close Shift & Arqueo Modal State
  const [isClosingShiftModalOpen, setIsClosingShiftModalOpen] = useState(false);
  const [closingCountedCashUSD, setClosingCountedCashUSD] = useState('');
  const [closingCountedCashBs, setClosingCountedCashBs] = useState('');
  const [closingCountedCashCOP, setClosingCountedCashCOP] = useState('');
  const [closingCountedTarjetaBs, setClosingCountedTarjetaBs] = useState('');
  const [closingNotes, setClosingNotes] = useState('');
  const [viewingShiftDetails, setViewingShiftDetails] = useState<any | null>(null);

  // Transfer / Merge Table Modal State
  const [transferSession, setTransferSession] = useState<any | null>(null);
  const [targetTableId, setTargetTableId] = useState<string>('');
  const [transferActionType, setTransferActionType] = useState<'move' | 'merge'>('move');
  const [isTransferring, setIsTransferring] = useState<boolean>(false);
  const [isShiftsLoading, setIsShiftsLoading] = useState<boolean>(true);
  const [cancellingSessionModal, setCancellingSessionModal] = useState<{
    session: any;
    reason: string;
    isSubmitting: boolean;
  } | null>(null);

  // Execute Table Transfer / Merge Handler
  const handleExecuteTableTransfer = async () => {
    if (!transferSession || !targetTableId) return;
    const targetTable = tables.find(t => t.id === targetTableId || String(t.number) === String(targetTableId));
    if (!targetTable) return;

    const sourceTableId = transferSession.tableId;
    const sourceTable = tables.find(t => t.id === sourceTableId || String(t.number) === String(sourceTableId) || String(t.number) === String(transferSession.tableNumber));

    setIsTransferring(true);
    try {
      if (transferActionType === 'move') {
        // 1. Update session table assignment
        await updateDoc(doc(db, 'sessions', transferSession.id), {
          tableId: targetTable.id,
          tableNumber: targetTable.number
        });

        // 2. Mark target table occupied in Firestore
        await updateDoc(doc(db, 'tables', targetTable.id), { status: 'occupied' }).catch(() => {});

        // 3. Mark source table free if no other active sessions remain on source table
        const otherSessionsOnSource = activeSessions.filter(s => s.id !== transferSession.id && (s.tableId === sourceTableId || String(s.tableNumber) === String(sourceTable?.number)));
        if (otherSessionsOnSource.length === 0 && sourceTable) {
          await updateDoc(doc(db, 'tables', sourceTable.id), { status: 'free' }).catch(() => {});
        }

        await logAction(
          'order',
          currentUser?.name || 'Caja',
          'Movió Mesa',
          `Movió comanda de ${formatTableLabel(transferSession.tableNumber || transferSession.tableId)} a ${formatTableLabel(targetTable.number)}`
        );
        playSuccessSound();
        showToast(`⚡ Comanda movida exitosamente a ${formatTableLabel(targetTable.number)}.`);
      } else {
        // Merge Action
        const existingTargetSession = activeSessions.find(s => s.id !== transferSession.id && (s.tableId === targetTable.id || String(s.tableNumber) === String(targetTable.number)));

        if (existingTargetSession) {
          const sourceAccounts = transferSession.accounts || [{ id: 'default', name: 'Cuenta 1', status: 'active' }];
          const targetAccounts = existingTargetSession.accounts || [{ id: 'default', name: 'Cuenta 1', status: 'active' }];

          // Migrate all orders from source session's accounts to target session's accounts
          for (const sAcc of sourceAccounts) {
            const sourceOrdersSnap = await getDocs(collection(db, 'sessions', transferSession.id, 'accounts', sAcc.id, 'orders'));
            let targetAccId = targetAccounts.find(ta => ta.name === sAcc.name)?.id || targetAccounts[0]?.id || 'default';

            for (const orderDoc of sourceOrdersSnap.docs) {
              const orderData = orderDoc.data();
              await addDoc(collection(db, 'sessions', existingTargetSession.id, 'accounts', targetAccId, 'orders'), {
                ...orderData,
                transferredFromSessionId: transferSession.id
              });
              await deleteDoc(doc(db, 'sessions', transferSession.id, 'accounts', sAcc.id, 'orders', orderDoc.id)).catch(() => {});
            }
          }

          // Combine accounts
          const mergedAccounts = [...targetAccounts];
          for (const sAcc of sourceAccounts) {
            if (!mergedAccounts.some(ta => ta.id === sAcc.id || ta.name === sAcc.name)) {
              mergedAccounts.push(sAcc);
            }
          }

          const newTotalAmount = (existingTargetSession.totalAmount || 0) + (transferSession.totalAmount || 0);

          await updateDoc(doc(db, 'sessions', existingTargetSession.id), {
            accounts: mergedAccounts,
            totalAmount: newTotalAmount
          });

          await deleteDoc(doc(db, 'sessions', transferSession.id));

          // Set source table free
          if (sourceTable) {
            const otherOnSource = activeSessions.filter(s => s.id !== transferSession.id && (s.tableId === sourceTableId || String(s.tableNumber) === String(sourceTable?.number)));
            if (otherOnSource.length <= 1) {
              await updateDoc(doc(db, 'tables', sourceTable.id), { status: 'free' }).catch(() => {});
            }
          }

          // Ensure target table is occupied
          await updateDoc(doc(db, 'tables', targetTable.id), { status: 'occupied' }).catch(() => {});

          await logAction(
            'order',
            currentUser?.name || 'Caja',
            'Unió Mesas',
            `Unió la cuenta de ${formatTableLabel(transferSession.tableNumber || transferSession.tableId)} con ${formatTableLabel(targetTable.number)}`
          );
          playSuccessSound();
          showToast(`⚡ Cuentas unidas en ${formatTableLabel(targetTable.number)}. Total consolidado: $${newTotalAmount.toFixed(2)} USD.`);
        } else {
          // Fallback to move if no active session on target
          await updateDoc(doc(db, 'sessions', transferSession.id), {
            tableId: targetTable.id,
            tableNumber: targetTable.number
          });
          await updateDoc(doc(db, 'tables', targetTable.id), { status: 'occupied' }).catch(() => {});

          if (sourceTable) {
            const otherOnSource = activeSessions.filter(s => s.id !== transferSession.id && (s.tableId === sourceTableId || String(s.tableNumber) === String(sourceTable?.number)));
            if (otherOnSource.length === 0) {
              await updateDoc(doc(db, 'tables', sourceTable.id), { status: 'free' }).catch(() => {});
            }
          }

          playSuccessSound();
          showToast(`⚡ Comanda movida a ${formatTableLabel(targetTable.number)}.`);
        }
      }
      setTransferSession(null);
    } catch (err) {
      console.error(err);
      playErrorSound();
      showToast('❌ Error ejecutando transferencia o unión de mesas.');
    } finally {
      setIsTransferring(false);
    }
  };

  // Keyboard Shortcuts Handler (F2: Cash, F4: Pago Movil, F8: Punto, F9: Zelle, ESC: Close)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        setMovementPaymentMethod('cash');
        if (!isCashMovementModalOpen) setIsCashMovementModalOpen(true);
      } else if (e.key === 'F4') {
        e.preventDefault();
        setMovementPaymentMethod('pago_movil');
        if (!isCashMovementModalOpen) setIsCashMovementModalOpen(true);
      } else if (e.key === 'F8') {
        e.preventDefault();
        setMovementPaymentMethod('punto');
        if (!isCashMovementModalOpen) setIsCashMovementModalOpen(true);
      } else if (e.key === 'F9') {
        e.preventDefault();
        setMovementPaymentMethod('zelle');
        if (!isCashMovementModalOpen) setIsCashMovementModalOpen(true);
      } else if (e.key === 'Escape') {
        setIsCashMovementModalOpen(false);
        setTransferSession(null);
        setIsOpeningShiftModalOpen(false);
        setIsClosingShiftModalOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isCashMovementModalOpen]);

  // Real-time listener for cashShifts, transactions & clients
  useEffect(() => {
    const unsubShifts = onSnapshot(collection(db, 'cashShifts'), (snap) => {
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      list.sort((a: any, b: any) => new Date(b.openedAt).getTime() - new Date(a.openedAt).getTime());
      setShiftsList(list);
      setIsShiftsLoading(false);
    }, (err) => {
      console.error('Error loading cashShifts in CajaView:', err);
      setIsShiftsLoading(false);
    });

    const unsubTx = onSnapshot(collection(db, 'transactions'), (snap) => {
      setAllTransactions(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    });

    const unsubClients = onSnapshot(collection(db, 'clients'), (snap) => {
      setClientsList(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    });

    return () => {
      unsubShifts();
      unsubTx();
      unsubClients();
    };
  }, []);

  const activeShift = shiftsList.find(s => s.status === 'open');

  // Calculate active shift metrics
  const activeShiftStartTime = activeShift ? new Date(activeShift.openedAt).getTime() : 0;

  // Unified reconciled entries: merges ALL real transactions (POS cash/divisa, split accounts, partial payments, Caja validations)
  // with completed/validated sessions so no closed table or payment is ever missing.
  const allReconciledEntries = useMemo(() => {
    const sessionsById = new Map<string, any>();
    allCompletedSessions.forEach(s => sessionsById.set(s.id, s));
    activeSessions.forEach(s => sessionsById.set(s.id, s));

    const txGroups = new Map<string, any[]>();
    allTransactions.forEach((tx: any) => {
      // Exclude voided transactions and CRM debt repayments from restaurant invoiced accounts
      if (tx.voided) return;
      if (String(tx.sessionId || '').startsWith('crm-debt-')) return;
      const amt = Number(tx.amount ?? (tx.amountCents ? tx.amountCents / 100 : 0));
      if (amt <= 0.009) return;
      const key = tx.isPartialPayment
        ? `partial_${tx.id}`
        : tx.sessionId
          ? `${tx.sessionId}__${tx.accountId || 'default'}`
          : `tx_${tx.id}`;
      const existing = txGroups.get(key) || [];
      existing.push(tx);
      txGroups.set(key, existing);
    });

    const entries: any[] = [];
    const coveredSessionIds = new Set<string>();

    txGroups.forEach((txs, groupKey) => {
      txs.sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime());
      const firstTx = txs[0];
      const baseSession = firstTx.sessionId ? sessionsById.get(firstTx.sessionId) : null;
      if (baseSession?.id) coveredSessionIds.add(baseSession.id);
      if (baseSession && (baseSession.status === 'cancelled' || baseSession.paymentStatus === 'voided')) return;

      const totalUSD = txs.reduce((sum, t) => sum + Number(t.amount ?? (t.amountCents ? t.amountCents / 100 : 0)), 0);
      if (totalUSD <= 0.009) return;
      const uniqueMethods = Array.from(new Set(txs.map(t => (t.method || 'efectivo').toLowerCase())));
      const method = uniqueMethods.length > 1 ? 'mixto' : (firstTx.method || baseSession?.payment?.method || 'efectivo');
      const refs = txs.map(t => t.reference).filter((r: any) => r && r !== 'N/A');
      const reference = refs.length > 0 ? refs.join(' / ') : (baseSession?.payment?.reference || 'N/A');
      const latestTs = firstTx.timestamp || baseSession?.payment?.timestamp || baseSession?.completedAt || baseSession?.createdAt || baseSession?.startTime || new Date().toISOString();
      const matchedAccount = baseSession?.accounts?.find((a: any) => a.id === firstTx.accountId);
      const summedCop = txs.reduce((sum, t) => sum + Number(t.amountCOP || 0), 0);
      const txCopRate = firstTx.copRateUsed || baseSession?.payment?.copRateUsed || undefined;
      const resolvedCurrency = firstTx.currency || baseSession?.payment?.currency || undefined;

      entries.push({
        ...(baseSession || {}),
        id: baseSession?.id || firstTx.sessionId || firstTx.id,
        _entryKey: groupKey,
        _txId: firstTx.id,
        _accountId: firstTx.accountId || null,
        _isPartialPayment: Boolean(firstTx.isPartialPayment),
        customerName:
          firstTx.clientName ||
          matchedAccount?.name ||
          baseSession?.customerName ||
          baseSession?.accounts?.[0]?.name ||
          'Cliente',
        waiterName: baseSession?.waiterName || firstTx.approvedBy || null,
        totalAmount: totalUSD,
        paymentMethod: method,
        paymentReference: reference !== 'N/A' ? reference : null,
        payment: {
          ...(baseSession?.payment || {}),
          accountId: firstTx.accountId || baseSession?.payment?.accountId || 'default',
          method,
          reference,
          currency: resolvedCurrency,
          amountCOP: summedCop > 0 ? summedCop : baseSession?.payment?.amountCOP,
          copRateUsed: txCopRate,
          totalUSD,
          totalBs: totalUSD * exchangeRate,
          timestamp: latestTs,
          approvedBy: firstTx.approvedBy || baseSession?.payment?.approvedBy,
          receiptImage: firstTx.receiptImage || baseSession?.payment?.receiptImage || null,
          mixedPayments: txs.length > 1
            ? txs.map(t => ({ method: t.method, amountUSD: Number(t.amount || 0), reference: t.reference || '' }))
            : (baseSession?.payment?.mixedPayments || null),
          creditClient: baseSession?.payment?.creditClient || null
        }
      });
    });

    // Include any validated/completed/credit sessions that don't have a transaction doc (skipping $0 empty ghost sessions)
    const fallbackCandidates = [
      ...activeSessions.filter(s => s.paymentStatus === 'validated' || Boolean(s.payment)),
      ...allCompletedSessions
    ];
    fallbackCandidates.forEach((s: any) => {
      if (!s?.id || coveredSessionIds.has(s.id) || s.status === 'cancelled' || s.paymentStatus === 'voided') return;
      const amt = Number(s.payment?.totalUSD ?? s.totalAmount ?? s.pendingPayment?.totalUSD ?? 0);
      if (amt <= 0.009) return;
      coveredSessionIds.add(s.id);
      const ts = s.payment?.timestamp || s.completedAt || s.closedAt || s.updatedAt || s.createdAt || s.startTime;
      entries.push({
        ...s,
        _entryKey: `sess_${s.id}`,
        payment: {
          ...(s.payment || {}),
          method: s.payment?.method || s.paymentMethod || s.pendingPayment?.method || 'efectivo',
          reference: s.payment?.reference || s.paymentReference || 'N/A',
          currency: s.payment?.currency || s.pendingPayment?.currency,
          amountCOP: s.payment?.amountCOP ?? s.pendingPayment?.amountCOP,
          copRateUsed: s.payment?.copRateUsed ?? s.pendingPayment?.copRateUsed,
          totalUSD: amt,
          totalBs: amt * exchangeRate,
          timestamp: ts || new Date().toISOString()
        }
      });
    });

    entries.sort((a, b) => {
      const timeA = new Date(a.payment?.timestamp || a.completedAt || a.createdAt || a.startTime || 0).getTime();
      const timeB = new Date(b.payment?.timestamp || b.completedAt || b.createdAt || b.startTime || 0).getTime();
      return timeB - timeA;
    });
    return entries;
  }, [allTransactions, activeSessions, allCompletedSessions, exchangeRate]);

  // Strictly invoiced TODAY (lo facturado hoy — includes crédito & all bills invoiced today, excludes old shift days)
  const todayInvoicedAccounts = useMemo(() => {
    const todayString = new Date().toDateString();
    return allReconciledEntries.filter((entry) => {
      const ts = entry.payment?.timestamp || entry.completedAt || entry.createdAt || entry.startTime;
      if (!ts) return false;
      const d = new Date(ts);
      return !Number.isNaN(d.getTime()) && d.toDateString() === todayString;
    });
  }, [allReconciledEntries]);

  // Reconciled accounts for Today OR Current Active Shift (consistent with Turno Activo & Últimas Conciliadas)
  const validatedSessions = useMemo(() => {
    const todayString = new Date().toDateString();
    return allReconciledEntries.filter((entry) => {
      const ts = entry.payment?.timestamp || entry.completedAt || entry.createdAt || entry.startTime;
      if (!ts) return false;
      const d = new Date(ts);
      if (Number.isNaN(d.getTime())) return false;
      const isToday = d.toDateString() === todayString;
      const isInActiveShift = activeShift && activeShiftStartTime > 0 && d.getTime() >= activeShiftStartTime;
      return isToday || isInActiveShift;
    });
  }, [allReconciledEntries, activeShift, activeShiftStartTime]);

  const completedSessions = useMemo(() => {
    const todayString = new Date().toDateString();
    return allCompletedSessions.filter((s: any) => {
      if (s.status === 'cancelled' || s.paymentStatus === 'voided') return false;
      const ts = s.payment?.timestamp || s.completedAt || s.closedAt || s.updatedAt || s.createdAt || s.startTime;
      if (!ts) return false;
      const d = new Date(ts);
      if (Number.isNaN(d.getTime())) return false;
      const isToday = d.toDateString() === todayString;
      const isInActiveShift = activeShift && activeShiftStartTime > 0 && d.getTime() >= activeShiftStartTime;
      return isToday || isInActiveShift;
    });
  }, [allCompletedSessions, activeShift, activeShiftStartTime]);

  const voidedSessionIds = useMemo(() => {
    const s = new Set<string>();
    allCompletedSessions.forEach(sess => {
      if (sess.status === 'cancelled' || sess.paymentStatus === 'voided') s.add(sess.id);
    });
    return s;
  }, [allCompletedSessions]);

  const shiftTransactions = activeShift ? allTransactions.filter(tx => {
    if (tx.voided) return false;
    if (tx.sessionId && voidedSessionIds.has(tx.sessionId)) return false;
    const txTime = new Date(tx.timestamp || 0).getTime();
    return txTime >= activeShiftStartTime;
  }) : [];

  const shiftCompletedSessions = activeShift ? validatedSessions.filter(s => {
    const ts = s.payment?.timestamp || s.completedAt || s.createdAt || s.startTime;
    return ts && new Date(ts).getTime() >= activeShiftStartTime;
  }) : [];

  // Set of session IDs that already have transaction records to prevent double counting
  const recordedSessionIds = new Set(shiftTransactions.map(tx => tx.sessionId).filter(Boolean));

  // Legacy completed sessions that don't have separate transaction documents
  const unrecordedSessions = shiftCompletedSessions.filter(s => !recordedSessionIds.has(s.id));

  // Helper payment matchers supporting all variants and aliases
  const isCashMethod = (m: string) => ['efectivo', 'cash', 'efectivo_usd', 'divisa'].includes((m || '').toLowerCase());
  const isCopMethod = (m: string, curr?: string) =>
    curr === 'COP' || ['pesos_cop', 'cop', 'efectivo_cop', 'pesos'].includes((m || '').toLowerCase());
  const isPagoMovilMethod = (m: string) => ['pago_movil', 'pagomovil'].includes((m || '').toLowerCase());
  const isZelleMethod = (m: string) => (m || '').toLowerCase() === 'zelle';
  const isTarjetaMethod = (m: string) => ['punto_de_venta', 'tarjeta', 'punto', 'tarjeta_debito', 'tarjeta_credito'].includes((m || '').toLowerCase());
  const isCreditoMethod = (m: string) => (m || '').toLowerCase() === 'credito';

  // Breakdowns by payment method during active shift
  const shiftCashUSD = shiftTransactions
    .filter(tx => isCashMethod(tx.method) && !isCopMethod(tx.method, tx.currency))
    .reduce((sum, tx) => sum + (tx.amount || 0), 0) +
    unrecordedSessions
      .filter(s => isCashMethod(s.payment?.method || s.paymentMethod) && !isCopMethod(s.payment?.method || s.paymentMethod, s.payment?.currency))
      .reduce((sum, s) => sum + (s.totalAmount || s.pendingPayment?.totalUSD || 0), 0);

  const shiftCopUSD = shiftTransactions
    .filter(tx => isCopMethod(tx.method, tx.currency))
    .reduce((sum, tx) => sum + (tx.amount || 0), 0) +
    unrecordedSessions
      .filter(s => isCopMethod(s.payment?.method || s.paymentMethod, s.payment?.currency))
      .reduce((sum, s) => sum + (s.totalAmount || s.pendingPayment?.totalUSD || 0), 0);

  const shiftCopAmount = shiftTransactions
    .filter(tx => isCopMethod(tx.method, tx.currency))
    .reduce((sum, tx) => sum + (Number(tx.amountCOP) || Math.round((tx.amount || 0) * (Number(tx.copRateUsed) || copRate))), 0) +
    unrecordedSessions
      .filter(s => isCopMethod(s.payment?.method || s.paymentMethod, s.payment?.currency))
      .reduce((sum, s) => sum + (Number(s.payment?.amountCOP) || Math.round((s.totalAmount || s.pendingPayment?.totalUSD || 0) * (Number(s.payment?.copRateUsed) || copRate))), 0);

  const shiftCashBs = shiftTransactions
    .filter(tx => (tx.method || '').toLowerCase() === 'efectivo_bs')
    .reduce((sum, tx) => sum + (Number(tx.amountBs) || (Number(tx.amount || 0) * exchangeRate)), 0);

  const shiftPagoMovilUSD = shiftTransactions
    .filter(tx => isPagoMovilMethod(tx.method))
    .reduce((sum, tx) => sum + (tx.amount || 0), 0) +
    unrecordedSessions
      .filter(s => isPagoMovilMethod(s.payment?.method || s.paymentMethod))
      .reduce((sum, s) => sum + (s.totalAmount || s.pendingPayment?.totalUSD || 0), 0);

  const shiftZelleUSD = shiftTransactions
    .filter(tx => isZelleMethod(tx.method))
    .reduce((sum, tx) => sum + (tx.amount || 0), 0) +
    unrecordedSessions
      .filter(s => isZelleMethod(s.payment?.method || s.paymentMethod))
      .reduce((sum, s) => sum + (s.totalAmount || s.pendingPayment?.totalUSD || 0), 0);

  const shiftTarjetaUSD = shiftTransactions
    .filter(tx => isTarjetaMethod(tx.method))
    .reduce((sum, tx) => sum + (tx.amount || 0), 0) +
    unrecordedSessions
      .filter(s => isTarjetaMethod(s.payment?.method || s.paymentMethod))
      .reduce((sum, s) => sum + (s.totalAmount || s.pendingPayment?.totalUSD || 0), 0);

  const shiftCreditoUSD = shiftTransactions
    .filter(tx => isCreditoMethod(tx.method))
    .reduce((sum, tx) => sum + (tx.amount || 0), 0) +
    unrecordedSessions
      .filter(s => isCreditoMethod(s.payment?.method || s.paymentMethod))
      .reduce((sum, s) => sum + (s.totalAmount || s.pendingPayment?.totalUSD || 0), 0);

  // Cash In / Cash Out movements during active shift
  const shiftCashMovements = activeShift?.cashMovements || [];
  const shiftCashInUSD = shiftCashMovements
    .filter((m: any) =>
      m.type === 'in' &&
      (m.isVueltoAdjustment ? m.paymentMethod === 'efectivo_usd' : m.paymentMethod !== 'pesos_cop')
    )
    .reduce((sum: number, m: any) => sum + (Number(m.amountUSD) || 0), 0);
  const shiftCashInBs = shiftCashMovements
    .filter((m: any) =>
      m.type === 'in' &&
      (m.isVueltoAdjustment ? m.paymentMethod === 'efectivo_bs' : m.paymentMethod !== 'pesos_cop')
    )
    .reduce((sum: number, m: any) => sum + (Number(m.amountBs) || 0), 0);
  const shiftCashInCOP = shiftCashMovements
    .filter((m: any) => m.type === 'in' && m.paymentMethod === 'pesos_cop')
    .reduce((sum: number, m: any) => sum + (Number(m.amountCOP) || 0), 0);
  const shiftCashOutUSD = shiftCashMovements
    .filter((m: any) =>
      m.type === 'out' &&
      (m.isVueltoAdjustment ? m.paymentMethod === 'efectivo_usd' : m.paymentMethod !== 'pesos_cop')
    )
    .reduce((sum: number, m: any) => sum + (Number(m.amountUSD) || 0), 0);
  const shiftCashOutBs = shiftCashMovements
    .filter((m: any) =>
      m.type === 'out' &&
      (m.isVueltoAdjustment ? m.paymentMethod === 'efectivo_bs' : m.paymentMethod !== 'pesos_cop')
    )
    .reduce((sum: number, m: any) => sum + (Number(m.amountBs) || 0), 0);
  const shiftCashOutCOP = shiftCashMovements
    .filter((m: any) => m.type === 'out' && m.paymentMethod === 'pesos_cop')
    .reduce((sum: number, m: any) => sum + (Number(m.amountCOP) || 0), 0);
  const shiftVueltoPagoMovilUSD = shiftCashMovements
    .filter((m: any) => m.type === 'out' && m.paymentMethod === 'pago_movil_vuelto')
    .reduce((sum: number, m: any) => sum + (Number(m.amountUSD) || 0), 0);
  const shiftVueltoPagoMovilBs = shiftCashMovements
    .filter((m: any) => m.type === 'out' && m.paymentMethod === 'pago_movil_vuelto')
    .reduce((sum: number, m: any) => sum + (Number(m.amountBs) || 0), 0);

  // Expected totals in register
  const expectedShiftCashUSD = (Number(activeShift?.initialCashUSD) || 0) + shiftCashUSD + shiftCashInUSD - shiftCashOutUSD;
  const expectedShiftCashBs = (Number(activeShift?.initialCashBs) || 0) + shiftCashBs + shiftCashInBs - shiftCashOutBs;
  const expectedShiftCashCOP = (Number(activeShift?.initialCashCOP) || 0) + shiftCopAmount + shiftCashInCOP - shiftCashOutCOP;

  const handleOpenShift = async () => {
    if (isSubmittingShift) return;
    if (activeShift) {
      showToast('⚠️ Ya existe un turno de caja abierto actualmente.');
      return;
    }
    setIsSubmittingShift(true);
    try {
      const cashier = openingCashierName.trim() || currentUser?.name || localStorage.getItem('demo_user_name') || 'Cajero';
      await addDoc(collection(db, 'cashShifts'), {
        shiftName: openingShiftName,
        openedBy: cashier,
        openedAt: new Date().toISOString(),
        status: 'open',
        initialCashUSD: Number(openingInitialCashUSD) || 0,
        initialCashBs: Number(openingInitialCashBs) || 0,
        initialCashCOP: Number(openingInitialCashCOP) || 0,
        openingNotes: openingNotes.trim(),
        cashMovements: []
      });

      await logAction('finance', cashier, 'Apertura de Turno de Caja', `Turno: ${openingShiftName} - Fondo: $${openingInitialCashUSD}`);
      playSuccessSound();
      showToast('🟢 Turno de Caja abierto exitosamente.');
      setIsOpeningShiftModalOpen(false);
      setOpeningNotes('');
    } catch (err) {
      console.error('Error opening cash shift:', err);
      playErrorSound();
      showToast('❌ Error al abrir el turno de caja.');
    } finally {
      setIsSubmittingShift(false);
    }
  };

  const handleSaveCashMovement = async () => {
    if (isSubmittingMovement || !activeShift) return;
    const usd = Number(movementAmountUSD) || 0;
    const bs = Number(movementAmountBs) || 0;
    const totalUSD = usd > 0 ? usd : (bs > 0 ? bs / exchangeRate : 0);

    if (totalUSD <= 0) {
      alert('Por favor ingresa un monto válido mayor a 0 en USD o Bs.');
      return;
    }
    if (!movementReason.trim()) {
      alert('Por favor indica la descripción o motivo del movimiento.');
      return;
    }
    if (movementType === 'in' && movementCategory === 'Cobro de Crédito' && !movementSelectedClientId) {
      alert('Por favor selecciona el cliente de crédito que realiza el pago.');
      return;
    }

    setIsSubmittingMovement(true);
    try {
      const cashier = currentUser?.name || localStorage.getItem('demo_user_name') || 'Caja';
      const calculatedTax = movementIsFiscal ? Number((totalUSD * (movementTaxRate / (100 + movementTaxRate))).toFixed(2)) : 0;
      const calculatedWithholding = (movementType === 'out' && movementIsFiscal && movementWithholdingRate > 0)
        ? Number((totalUSD * (movementWithholdingRate / 100)).toFixed(2))
        : 0;

      const activeAccs = (financeAccounts || []).filter(a => a.isActive !== false);
      const selectedMovAcc = activeAccs.find(a => a.id === movementFinanceAccountId)
        || findAccountsForMethod(activeAccs, movementPaymentMethod)[0]
        || activeAccs[0]
        || null;

      const movementAmountCOP = normalizeMethodCode(movementPaymentMethod) === 'pesos_cop' ? Math.round(totalUSD * copRate) : undefined;
      const newMovement = {
        id: `mov_${Date.now()}`,
        type: movementType,
        category: movementCategory,
        amountUSD: totalUSD,
        amountBs: bs > 0 ? bs : totalUSD * exchangeRate,
        ...(movementAmountCOP ? { amountCOP: movementAmountCOP, copRateUsed: copRate } : {}),
        reason: movementReason.trim(),
        paymentMethod: movementPaymentMethod,
        ...(selectedMovAcc ? { financeAccountId: selectedMovAcc.id, financeAccountName: selectedMovAcc.name } : {}),
        isFiscal: movementIsFiscal,
        fiscalInvoice: movementFiscalInvoice,
        timestamp: new Date().toISOString(),
        registeredBy: cashier
      };

      const updatedMovements = [...(activeShift.cashMovements || []), newMovement];
      await updateDoc(doc(db, 'cashShifts', activeShift.id), {
        cashMovements: updatedMovements
      });

      // Post to finance_entries for full P&L, ledger, and fiscal sync
      await addDoc(collection(db, 'finance_entries'), {
        type: movementType === 'in' ? 'income' : 'expense',
        category: movementCategory,
        amount: totalUSD,
        ...(movementAmountCOP ? { amountCOP: movementAmountCOP, copRateUsed: copRate, currency: 'COP' } : {}),
        description: `[Caja - ${activeShift.shiftName}] ${movementReason.trim()}`,
        timestamp: new Date().toISOString(),
        isFiscal: movementIsFiscal,
        fiscalInvoice: movementFiscalInvoice || '',
        taxRate: movementTaxRate,
        taxAmount: calculatedTax,
        withholdingRate: movementWithholdingRate,
        withholdingAmount: calculatedWithholding,
        paymentMethod: movementPaymentMethod,
        ...(selectedMovAcc ? { financeAccountId: selectedMovAcc.id, financeAccountName: selectedMovAcc.name } : {}),
        registeredBy: cashier,
        shiftId: activeShift.id
      });

      // Reduce debt in CRM client profile if Cobro de Crédito
      if (movementType === 'in' && movementCategory === 'Cobro de Crédito' && movementSelectedClientId) {
        const clientRef = doc(db, 'clients', movementSelectedClientId);
        const clientSnap = await getDoc(clientRef);
        if (clientSnap.exists()) {
          const currentDebt = clientSnap.data().debt || 0;
          await updateDoc(clientRef, {
            debt: Math.max(0, currentDebt - totalUSD)
          });
        }
      }

      await logAction('finance', cashier, `Movimiento de Caja (${movementType === 'in' ? 'Ingreso' : 'Egreso'})`, `USD: $${totalUSD.toFixed(2)} - Cat: ${movementCategory} - Motivo: ${movementReason}`);
      playCashSound();
      showToast(`✅ ${movementType === 'in' ? 'Ingreso' : 'Egreso'} registrado y sincronizado con Finanzas.`);
      setIsCashMovementModalOpen(false);
      setMovementAmountUSD('');
      setMovementAmountBs('');
      setMovementReason('');
      setMovementFinanceAccountId('');
      setMovementIsFiscal(false);
      setMovementFiscalInvoice('');
      setMovementSelectedClientId('');
    } catch (err) {
      console.error('Error saving cash movement:', err);
      playErrorSound();
      showToast('❌ Error al registrar movimiento.');
    } finally {
      setIsSubmittingMovement(false);
    }
  };

  const openUnclosedSessions = useMemo(() => {
    return activeSessions.filter(s => s.status === 'active');
  }, [activeSessions]);

  const handleCloseShift = async () => {
    if (isSubmittingShift || !activeShift) return;

    if (openUnclosedSessions.length > 0) {
      playErrorSound();
      alert(`⚠️ BLOQUEO DE CIERRE DE CAJA:\n\nNo es posible cerrar el turno de caja porque existen ${openUnclosedSessions.length} cuenta(s) o pedido(s) abiertos sin cobro ni cierre registrado.\n\nPor favor, cobra o finaliza todas las cuentas activas antes de procesar el Cierre Z.`);
      return;
    }

    setIsSubmittingShift(true);
    try {
      const cashier = currentUser?.name || localStorage.getItem('demo_user_name') || 'Caja';
      const actualUSD = Number(closingCountedCashUSD) || 0;
      const actualBs = Number(closingCountedCashBs) || 0;
      const actualCOP = Number(closingCountedCashCOP) || 0;
      const actualTarjetaBs = Number(closingCountedTarjetaBs) || 0;

      const diffUSD = actualUSD - expectedShiftCashUSD;
      const diffBs = actualBs - expectedShiftCashBs;
      const diffCOP = actualCOP - expectedShiftCashCOP;

      const salesSummary = {
        totalCollectedUSD: shiftCashUSD + shiftCopUSD + shiftPagoMovilUSD + shiftZelleUSD + shiftTarjetaUSD + shiftCreditoUSD,
        cashUSD: shiftCashUSD,
        cashBs: shiftCashBs,
        copUSD: shiftCopUSD,
        copAmount: shiftCopAmount,
        pagoMovilUSD: shiftPagoMovilUSD,
        zelleUSD: shiftZelleUSD,
        tarjetaUSD: shiftTarjetaUSD,
        creditoUSD: shiftCreditoUSD,
        totalOrdersCount: shiftCompletedSessions.length
      };

      const closedData = {
        status: 'closed',
        closedBy: cashier,
        closedAt: new Date().toISOString(),
        closingNotes: closingNotes.trim(),
        expectedCashUSD: expectedShiftCashUSD,
        expectedCashBs: expectedShiftCashBs,
        expectedCashCOP: expectedShiftCashCOP,
        actualCashUSD: actualUSD,
        actualCashBs: actualBs,
        actualCashCOP: actualCOP,
        actualTarjetaBs: actualTarjetaBs,
        differenceUSD: diffUSD,
        differenceBs: diffBs,
        differenceCOP: diffCOP,
        salesSummary
      };

      await updateDoc(doc(db, 'cashShifts', activeShift.id), closedData);

      await logAction('finance', cashier, 'Cierre y Arqueo de Turno de Caja', `Turno: ${activeShift.shiftName} - Dif ${activeCurrency}: ${formatPrice(diffUSD)}`);
      playCashSound();
      showToast('🔒 Turno de Caja cerrado y arqueado correctamente.');
      setIsClosingShiftModalOpen(false);
      setViewingShiftDetails({ id: activeShift.id, ...activeShift, ...closedData });
    } catch (err) {
      console.error('Error closing shift:', err);
      playErrorSound();
      showToast('❌ Error al cerrar el turno.');
    } finally {
      setIsSubmittingShift(false);
    }
  };

  const [viewingDeliveryOrder, setViewingDeliveryOrder] = useState<any | null>(null);
  const [deliveryOrders, setDeliveryOrders] = useState<any[]>([]);

  // Full-screen Payment and Confirmation State (Matches POS Process Payment Flow)
  const [cajaPayingSession, setCajaPayingSession] = useState<any | null>(null);
  const [cajaPayingOrders, setCajaPayingOrders] = useState<any[]>([]);
  const [cajaPaymentMethod, setCajaPaymentMethod] = useState<string>('pago_movil');
  const [cajaPaymentRef, setCajaPaymentRef] = useState<string>('');
  const [cajaReceiptImage, setCajaReceiptImage] = useState<string | null>(null);
  const [cajaPaymentCurrency, setCajaPaymentCurrency] = useState<'Bs' | 'USD' | 'COP'>('Bs');
  const [cajaCashReceivedUSD, setCajaCashReceivedUSD] = useState<string>('');
  const [cajaCashReceivedBs, setCajaCashReceivedBs] = useState<string>('');
  const [cajaCashReceivedCOP, setCajaCashReceivedCOP] = useState<string>('');
  const [cajaChangeCurrency, setCajaChangeCurrency] = useState<ChangeCurrency>('USD');
  const [cajaChangeMethod, setCajaChangeMethod] = useState<ChangeMethod>('efectivo_usd');
  const [cajaVueltoPhone, setCajaVueltoPhone] = useState<string>('');
  const [cajaVueltoBank, setCajaVueltoBank] = useState<string>('Banesco');
  const [cajaVueltoIdNumber, setCajaVueltoIdNumber] = useState<string>('');
  const [cajaVueltoRef, setCajaVueltoRef] = useState<string>('');
  const [cajaAppliedCoupon, setCajaAppliedCoupon] = useState<any | null>(null);
  const [cajaCouponCode, setCajaCouponCode] = useState<string>('');
  const [cajaCouponError, setCajaCouponError] = useState<string | null>(null);
  const [cajaCrmMode, setCajaCrmMode] = useState<'none' | 'existing' | 'new'>('none');
  const [cajaSelectedClientId, setCajaSelectedClientId] = useState<string>('');
  const [cajaNewClientName, setCajaNewClientName] = useState<string>('');
  const [cajaNewClientPhone, setCajaNewClientPhone] = useState<string>('');
  const [cajaNewClientCedula, setCajaNewClientCedula] = useState<string>('');
  const [cajaReceivedAccountId, setCajaReceivedAccountId] = useState<string>('');
  const [cajaChangeAccountId, setCajaChangeAccountId] = useState<string>('');
  const [cajaChangeMethodId, setCajaChangeMethodId] = useState<string>('');
  const [cajaChangeMethodName, setCajaChangeMethodName] = useState<string>('');
  const [cajaUseClientAbono, setCajaUseClientAbono] = useState<boolean>(false);
  const [cajaAppliedAbonoInput, setCajaAppliedAbonoInput] = useState<string>('');
  const [cajaIncludeService, setCajaIncludeService] = useState<boolean>(true);
  const [cajaIncludeIgtf, setCajaIncludeIgtf] = useState<boolean>(true);
  const [cajaPagoMovilBank, setCajaPagoMovilBank] = useState<string>('');
  const [cajaPagoMovilPhone, setCajaPagoMovilPhone] = useState<string>('');
  const [cajaMixedPayments, setCajaMixedPayments] = useState<Array<{
    id: string;
    method: string;
    amountUSD: string;
    reference: string;
    accountId: string;
    senderBank?: string;
    senderPhone?: string;
  }>>([]);
  const [cajaCreditAddress, setCajaCreditAddress] = useState<string>('');
  const [cajaCreditEmail, setCajaCreditEmail] = useState<string>('');
  const [isSubmittingCajaPayment, setIsSubmittingCajaPayment] = useState<boolean>(false);

  const [viewingCompletedSession, setViewingCompletedSession] = useState<any | null>(null);
  const [completedSessionOrders, setCompletedSessionOrders] = useState<any[]>([]);
  const [isLoadingCompletedOrders, setIsLoadingCompletedOrders] = useState(false);
  const [viewingTicketData, setViewingTicketData] = useState<ThermalReceiptData | null>(null);
  const [isLoadingTicket, setIsLoadingTicket] = useState(false);

  const buildThermalReceiptData = (
    session: any,
    orders: any[],
    options?: {
      isPreBill?: boolean;
      overrideSubtotal?: number;
      overrideDiscount?: number;
      overrideServiceCharge?: number;
      overrideTotal?: number;
    }
  ): ThermalReceiptData => {
    const isPreBill = Boolean(options?.isPreBill);
    const isDelivery =
      session.type === 'delivery' ||
      session.type === 'takeout' ||
      session.type === 'pickup' ||
      session.tableId === 'delivery' ||
      session.tableId?.startsWith('delivery') ||
      !!session.deliveryType;

    const matchedTable = tables.find(
      (t: any) =>
        t.id === session.tableId ||
        (session.tableNumber && String(t.number) === String(session.tableNumber))
    );
    const tableLabel = isDelivery
      ? undefined
      : matchedTable
        ? formatTableLabel(matchedTable.number)
        : session.tableName
          ? formatTableLabel(session.tableName)
          : session.tableNumber
            ? formatTableLabel(session.tableNumber)
            : undefined;

    const crmClient = session.clientId ? clientsList.find((c: any) => c.id === session.clientId) : null;
    const isCredit = !isPreBill && (session.payment?.method === 'credito' || session.paymentMethod === 'credito');
    const paidAccount = session.accounts?.find(
      (a: any) => a.id === session.payment?.accountId || a.status === 'paid'
    );
    const baseName = isCredit
      ? session.payment?.creditClient?.nombre
      : session.customerName || crmClient?.name || paidAccount?.name || session.accounts?.[0]?.name || '';
    const customerDisplay = tableLabel
      ? baseName && !baseName.toLowerCase().includes(tableLabel.toLowerCase())
        ? `${tableLabel} (${baseName})`
        : baseName || tableLabel
      : baseName || 'Consumidor Final';

    const deliveryFee = Number(session.deliveryFee || 0);
    const discountAmt = options?.overrideDiscount ?? Number(session.payment?.discountAmount ?? session.discountAmount ?? 0);
    const serviceAmt = options?.overrideServiceCharge ?? Number(session.payment?.tipUSD ?? session.tipUSD ?? 0);
    const totalAmount = options?.overrideTotal !== undefined
      ? options.overrideTotal
      : Number(
          session.payment?.totalUSD ??
          session.pendingPayment?.totalUSD ??
          session.totalAmount ??
          0
        );

    const mappedItems = orders
      .filter((o: any) => o.status !== 'cancelled' && o.status !== 'rejected')
      .map((o: any) => {
        const noteParts: string[] = [];
        if (o.excludedIngredients && o.excludedIngredients.length > 0) {
          noteParts.push(`SIN: ${o.excludedIngredients.join(', ')}`);
        }
        if (o.extras && o.extras.length > 0) {
          noteParts.push(`EXTRA: ${o.extras.map((ex: any) => ex.name || ex).join(', ')}`);
        }
        if (o.note) noteParts.push(o.note);
        return {
          name: o.itemName || o.name || o.menuItem?.name || 'Producto',
          qty: Number(o.quantity || 1),
          price: Number(o.price || 0),
          note: noteParts.length > 0 ? noteParts.join(' | ') : undefined,
          customOptions: Array.isArray(o.customOptions) ? o.customOptions : undefined
        };
      });

    const itemsSubtotal = options?.overrideSubtotal !== undefined
      ? options.overrideSubtotal
      : mappedItems.reduce((sum, it) => sum + it.price * it.qty, 0);
    const finalItems =
      mappedItems.length > 0
        ? mappedItems
        : [
            {
              name: tableLabel ? `Consumo ${tableLabel}` : 'Consumo Registrado',
              qty: 1,
              price: Math.max(0, totalAmount - deliveryFee)
            }
          ];

    const computedTotal = totalAmount > 0
      ? totalAmount
      : Math.max(0, itemsSubtotal - discountAmt + serviceAmt + deliveryFee);

    return {
      id: session.id,
      isPreBill,
      timestamp: isPreBill
        ? new Date().toISOString()
        : (
            session.payment?.timestamp ||
            session.completedAt ||
            session.startTime ||
            new Date().toISOString()
          ),
      customerName: customerDisplay,
      customerPhone: session.customerPhone || session.payment?.creditClient?.tlf || crmClient?.phone,
      customerCedula: session.customerCedula || session.payment?.creditClient?.cedula || crmClient?.cedula,
      customerAddress: session.customerAddress || session.payment?.creditClient?.direccion || crmClient?.address,
      deliveryType:
        session.deliveryType ||
        (isDelivery ? (session.type === 'pickup' || session.type === 'takeout' ? 'pickup' : 'delivery') : 'dinein'),
      deliveryZoneName: session.deliveryZoneName,
      deliveryFee: deliveryFee > 0 ? deliveryFee : undefined,
      deliveryReference: session.deliveryReference,
      whatsappLocation: session.whatsappLocation || session.locationUrl,
      waiterName: session.waiterName || (!isPreBill ? session.payment?.approvedBy : undefined),
      tableName: tableLabel,
      items: finalItems,
      subtotalAmount: itemsSubtotal > 0 ? itemsSubtotal : Math.max(0, computedTotal - deliveryFee),
      discountAmount: discountAmt > 0 ? discountAmt : undefined,
      serviceChargeAmount: serviceAmt > 0 ? serviceAmt : undefined,
      totalAmount: computedTotal,
      ...(isPreBill ? {} : {
        paymentMethod: session.payment?.method || session.paymentMethod || session.pendingPayment?.method,
        paymentReference:
          session.payment?.reference && session.payment.reference !== 'N/A'
            ? session.payment.reference
            : session.paymentReference || session.pendingPayment?.reference,
        paymentCurrency: session.payment?.currency || session.pendingPayment?.currency,
        amountCOP: session.payment?.amountCOP ?? session.pendingPayment?.amountCOP,
        copRateUsed: session.payment?.copRateUsed ?? session.pendingPayment?.copRateUsed,
        cashReceivedUSD: session.payment?.cashReceivedUSD ?? session.pendingPayment?.cashReceivedUSD ?? session.cashReceivedUSD,
        cashReceivedBs: session.payment?.cashReceivedBs ?? session.pendingPayment?.cashReceivedBs,
        cashReceivedCOP: session.payment?.cashReceivedCOP ?? session.pendingPayment?.cashReceivedCOP,
        changeGivenUSD: session.payment?.changeGivenUSD ?? session.pendingPayment?.changeGivenUSD ?? session.changeGivenUSD,
        changeGivenBs: session.payment?.changeGivenBs ?? session.pendingPayment?.changeGivenBs ?? session.changeGivenBs,
        changeGivenCOP: session.payment?.changeGivenCOP ?? session.pendingPayment?.changeGivenCOP ?? session.changeGivenCOP,
        changeCurrency: session.payment?.changeCurrency ?? session.pendingPayment?.changeCurrency ?? session.changeCurrency,
        changeMethod: session.payment?.changeMethod ?? session.pendingPayment?.changeMethod ?? session.changeMethod,
        vueltoPagoMovilDetails: session.payment?.vueltoPagoMovilDetails ?? session.pendingPayment?.vueltoPagoMovilDetails ?? session.vueltoPagoMovilDetails,
        receivedFinanceAccountName: session.payment?.receivedFinanceAccountName ?? session.pendingPayment?.receivedFinanceAccountName,
        changeFinanceAccountName: session.payment?.changeFinanceAccountName ?? session.pendingPayment?.changeFinanceAccountName,
        changePaymentMethodName: session.payment?.changePaymentMethodName ?? session.pendingPayment?.changePaymentMethodName,
        abonoClientName: session.payment?.abonoClientName ?? session.pendingPayment?.abonoClientName,
        abonoAppliedUSD: session.payment?.abonoAppliedUSD ?? session.pendingPayment?.abonoAppliedUSD
      })
    };
  };

  const openReceiptTicketForSession = async (session: any, preloadedOrders?: any[]) => {
    if (!session) return;
    if (preloadedOrders && preloadedOrders.length > 0) {
      setViewingTicketData(buildThermalReceiptData(session, preloadedOrders));
      return;
    }
    setIsLoadingTicket(true);
    try {
      const targetAccountId = session._accountId || session.payment?.accountId;
      const allAccounts =
        session.accounts && session.accounts.length > 0
          ? session.accounts
          : [{ id: targetAccountId || 'default', name: 'Única' }];
      const accountsList =
        targetAccountId && allAccounts.length > 1
          ? allAccounts.filter((a: any) => a.id === targetAccountId)
          : allAccounts;
      const effectiveAccounts = accountsList.length > 0 ? accountsList : allAccounts;
      const fetchedOrders: any[] = [];
      for (const acc of effectiveAccounts) {
        const accId = acc.id || 'default';
        const ordersRef = collection(db, 'sessions', session.id, 'accounts', accId, 'orders');
        const snap = await getDocs(ordersRef);
        snap.forEach((docSnap) => {
          fetchedOrders.push({
            id: docSnap.id,
            accountId: accId,
            accountName: acc.name,
            ...docSnap.data()
          });
        });
      }
      setViewingTicketData(buildThermalReceiptData(session, fetchedOrders));
    } catch (err) {
      console.error('Error loading receipt ticket orders:', err);
      setViewingTicketData(buildThermalReceiptData(session, []));
    } finally {
      setIsLoadingTicket(false);
    }
  };

  const openPreBillForSession = async (
    session: any,
    preloadedOrders?: any[],
    overrides?: { overrideDiscount?: number; overrideTotal?: number }
  ) => {
    if (!session) return;
    const buildAndShow = (orders: any[]) => {
      const validOrders = orders.filter((o: any) => o.status !== 'cancelled' && o.status !== 'rejected');
      const itemsSub = validOrders.reduce((sum, o) => sum + (Number(o.price || 0) * Number(o.quantity || 1)), 0);
      const feeToAdd = session.deliveryFee && !validOrders.some(o => o?.isDeliveryFee) ? Number(session.deliveryFee || 0) : 0;
      const fallbackSub = itemsSub > 0 ? itemsSub : Math.max(0, Number(session.totalAmount || 0) - feeToAdd);
      const disc = Number(overrides?.overrideDiscount ?? 0);
      const computedTotal = overrides?.overrideTotal !== undefined
        ? overrides.overrideTotal
        : Math.max(0, fallbackSub - disc + feeToAdd);
      setViewingTicketData(
        buildThermalReceiptData(session, validOrders, {
          isPreBill: true,
          overrideSubtotal: fallbackSub,
          overrideDiscount: disc,
          overrideTotal: computedTotal
        })
      );
    };

    if (preloadedOrders && preloadedOrders.length > 0) {
      buildAndShow(preloadedOrders);
      return;
    }

    setIsLoadingTicket(true);
    try {
      const allAccounts =
        session.accounts && session.accounts.length > 0
          ? session.accounts
          : [{ id: 'default', name: 'Única', status: 'active' }];
      const unpaidAccounts = allAccounts.filter((a: any) => a.status !== 'paid');
      const effectiveAccounts = unpaidAccounts.length > 0 ? unpaidAccounts : allAccounts;
      const fetchedOrders: any[] = [];
      for (const acc of effectiveAccounts) {
        const accId = acc.id || 'default';
        const ordersRef = collection(db, 'sessions', session.id, 'accounts', accId, 'orders');
        const snap = await getDocs(ordersRef);
        snap.forEach((docSnap) => {
          fetchedOrders.push({
            id: docSnap.id,
            accountId: accId,
            accountName: acc.name,
            ...docSnap.data()
          });
        });
      }
      buildAndShow(fetchedOrders);
    } catch (err) {
      console.error('Error loading pre-bill orders:', err);
      buildAndShow([]);
    } finally {
      setIsLoadingTicket(false);
    }
  };

  // Listen for global search selection
  useEffect(() => {
    const handleOpenCajaSession = (e: any) => {
      if (e.detail?.session) {
        const sess = e.detail.session;
        if (sess.deliveryType || sess.type === 'delivery' || sess.type === 'pickup' || sess.customerName) {
          setActiveTab('delivery_pickup');
          setViewingDeliveryOrder(sess);
        } else if (sess.paymentStatus === 'pending_validation') {
          setActiveTab('validation');
          setConfirmingSession({ session: sess, type: 'approve' });
        } else {
          setActiveTab('tables');
          if (sess.tableId) {
            setViewingDeliveryOrder(sess);
          }
        }
      } else if (e.detail?.tab) {
        setActiveTab(e.detail.tab);
      }
    };
    const handleSetCajaTab = (e: any) => {
      if (e.detail) {
        setActiveTab(e.detail);
      }
    };
    window.addEventListener('open_caja_session', handleOpenCajaSession);
    window.addEventListener('set_caja_tab', handleSetCajaTab);
    return () => {
      window.removeEventListener('open_caja_session', handleOpenCajaSession);
      window.removeEventListener('set_caja_tab', handleSetCajaTab);
    };
  }, []);

  useEffect(() => {
    if (!viewingCompletedSession) {
      setCompletedSessionOrders([]);
      return;
    }

    const fetchCompletedOrders = async () => {
      setIsLoadingCompletedOrders(true);
      try {
        const accountsList = viewingCompletedSession.accounts || [{ id: 'default', name: 'Única' }];
        const allOrders: any[] = [];
        
        for (const acc of accountsList) {
          const ordersRef = collection(db, 'sessions', viewingCompletedSession.id, 'accounts', acc.id, 'orders');
          const snap = await getDocs(ordersRef);
          snap.forEach(docSnap => {
            allOrders.push({
              id: docSnap.id,
              accountId: acc.id,
              accountName: acc.name,
              ...docSnap.data()
            });
          });
        }
        
        setCompletedSessionOrders(allOrders);
      } catch (err) {
        console.error('Error fetching completed session orders:', err);
      } finally {
        setIsLoadingCompletedOrders(false);
      }
    };

    fetchCompletedOrders();
  }, [viewingCompletedSession]);

  useEffect(() => {
    if (!viewingDeliveryOrder) {
      setDeliveryOrders([]);
      return;
    }
    const unsub = onSnapshot(
      collection(db, 'sessions', viewingDeliveryOrder.id, 'accounts', 'default', 'orders'),
      (snap) => {
        setDeliveryOrders(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      }
    );
    return () => unsub();
  }, [viewingDeliveryOrder]);

  useEffect(() => {
    if (!cajaPayingSession?.id) {
      setCajaPayingOrders([]);
      return;
    }
    const accounts = Array.isArray(cajaPayingSession.accounts) && cajaPayingSession.accounts.length > 0 
      ? cajaPayingSession.accounts 
      : [{ id: 'default' }];
    const unsubs: (() => void)[] = [];
    const ordersMap = new Map<string, any>();

    accounts.forEach((acc: any) => {
      const accId = acc?.id || 'default';
      const ordersRef = collection(db, 'sessions', cajaPayingSession.id, 'accounts', accId, 'orders');
      const unsub = onSnapshot(ordersRef, (snap) => {
        snap.docs.forEach(d => ordersMap.set(d.id, { id: d.id, ...d.data() }));
        setCajaPayingOrders(Array.from(ordersMap.values()));
      }, (err) => {
        console.warn('Orders listener error in CajaView:', err);
      });
      unsubs.push(unsub);
    });

    return () => {
      unsubs.forEach(u => u());
    };
  }, [cajaPayingSession]);

  const serviceChargePercent = Number((settings as any)?.defaultTipPercent ?? 10) || 10;
  const isCajaServiceEligible = Boolean(
    cajaPayingSession &&
    !isDeliverySession(cajaPayingSession) &&
    (settings as any)?.serviceChargeEnabled !== false &&
    (settings as any)?.suggestedTipsEnabled !== false
  );

  const cajaPayingBreakdown = useMemo(() => {
    if (!cajaPayingSession) {
      return { itemsSubtotal: 0, deliveryFee: 0, couponDiscount: 0, serviceUSD: 0, totalUSD: 0 };
    }
    const itemsSubtotal = cajaPayingOrders && cajaPayingOrders.length > 0
      ? cajaPayingOrders.reduce((sum, o) => sum + ((Number(o?.price) || 0) * (Number(o?.quantity) || 1)), 0)
      : (Number(cajaPayingSession.totalAmount) || Number(cajaPayingSession.pendingPayment?.totalUSD) || 0);

    const deliveryFee = cajaPayingSession.deliveryFee && !cajaPayingOrders.some(o => o?.isDeliveryFee)
      ? Number(cajaPayingSession.deliveryFee) || 0
      : 0;

    let couponDiscount = 0;
    if (cajaAppliedCoupon) {
      if (cajaAppliedCoupon.discountType === 'percentage') {
        couponDiscount = (itemsSubtotal * (Number(cajaAppliedCoupon.discountValue) || 0)) / 100;
      } else {
        couponDiscount = Number(cajaAppliedCoupon.discountValue) || 0;
      }
      couponDiscount = Math.min(itemsSubtotal, Math.max(0, couponDiscount));
    }

    const subtotalAfterDiscount = Math.max(0, itemsSubtotal - couponDiscount);
    const serviceUSD = (isCajaServiceEligible && cajaIncludeService)
      ? Number((subtotalAfterDiscount * (serviceChargePercent / 100)).toFixed(2))
      : 0;
    const totalUSD = Number((subtotalAfterDiscount + deliveryFee + serviceUSD).toFixed(2));
    return {
      itemsSubtotal,
      deliveryFee,
      couponDiscount,
      serviceUSD,
      totalUSD: Number.isFinite(totalUSD) ? Math.max(0, totalUSD) : 0
    };
  }, [cajaPayingSession, cajaPayingOrders, cajaAppliedCoupon, isCajaServiceEligible, cajaIncludeService, serviceChargePercent]);

  const cajaPayingTotalUSD = cajaPayingBreakdown.totalUSD;

  const activeFinanceAccounts = useMemo(
    () => (financeAccounts || []).filter(a => a.isActive !== false),
    [financeAccounts]
  );

  const availableCajaPaymentMethods = useMemo(() => {
    const rawList =
      Array.isArray((settings as any)?.paymentMethodsList) && (settings as any).paymentMethodsList.length > 0
        ? [...(settings as any).paymentMethodsList]
        : [...DEFAULT_PAYMENT_METHODS];
    const creditAllowed = settings?.creditEnabled !== false;
    if (creditAllowed && !rawList.some((m: any) => m.id === 'credito' || normalizeMethodCode(m.id) === 'credito')) {
      const creditDef = DEFAULT_PAYMENT_METHODS.find(m => m.id === 'credito');
      if (creditDef) rawList.push({ ...creditDef, enabled: true });
    }
    const filtered = rawList.filter((m: any) => {
      if (m.id === 'credito' || normalizeMethodCode(m.id) === 'credito') return creditAllowed;
      if (m.enabled === false) return false;
      return true;
    });
    if (!filtered.some((m: any) => m.id === 'mixto' || normalizeMethodCode(m.id) === 'mixto')) {
      filtered.push({
        id: 'mixto',
        name: 'Pago Mixto',
        currency: 'MIX',
        icon: '🧾',
        enabled: true,
        requiresReference: false
      });
    }
    return filtered;
  }, [settings]);

  const isCopEnabledInSettings = useMemo(() => {
    return availableCajaPaymentMethods.some(
      (m: any) => m.id === 'pesos_cop' || m.currency === 'COP' || m.type === 'pesos_cop'
    );
  }, [availableCajaPaymentMethods]);

  const selectedCajaMethodObj = useMemo(
    () => availableCajaPaymentMethods.find((m: any) => m.id === cajaPaymentMethod),
    [availableCajaPaymentMethods, cajaPaymentMethod]
  );

  const candidateCajaReceivingAccounts = useMemo(
    () => findAccountsForMethod(activeFinanceAccounts, cajaPaymentMethod, selectedCajaMethodObj),
    [activeFinanceAccounts, cajaPaymentMethod, selectedCajaMethodObj]
  );

  useEffect(() => {
    if (cajaPaymentMethod === 'credito' || cajaPaymentMethod === 'mixto') {
      setCajaReceivedAccountId('');
      return;
    }
    setCajaReceivedAccountId(prev => {
      if (prev && candidateCajaReceivingAccounts.some(a => a.id === prev)) {
        return prev;
      }
      if (candidateCajaReceivingAccounts.length > 0) {
        return candidateCajaReceivingAccounts[0].id;
      }
      return '';
    });
  }, [cajaPaymentMethod, candidateCajaReceivingAccounts, activeFinanceAccounts]);

  const handleStartCajaPayment = (session: any) => {
    setCajaPayingSession(session);
    const tentativeNorm = normalizeMethodCode(session.paymentMethod || '');
    const matchedMethod = availableCajaPaymentMethods.find(
      (m: any) => m.id === session.paymentMethod || normalizeMethodCode(m.id) === tentativeNorm
    ) || availableCajaPaymentMethods[0];

    const chosenId = matchedMethod?.id || 'pago_movil';
    const chosenNorm = normalizeMethodCode(chosenId);
    const chosenCurrency: 'Bs' | 'USD' | 'COP' =
      matchedMethod?.currency === 'COP' || chosenNorm === 'pesos_cop'
        ? 'COP'
        : (matchedMethod?.currency === 'VES' || matchedMethod?.currency === 'Bs' || ['pago_movil', 'punto', 'efectivo_bs', 'bank_transfer'].includes(chosenNorm))
          ? 'Bs'
          : 'USD';

    setCajaPaymentMethod(chosenId);
    setCajaPaymentCurrency(chosenCurrency);
    if (chosenNorm === 'pesos_cop') {
      setCajaChangeCurrency('COP');
      setCajaChangeMethod('pesos_cop');
    } else if (chosenNorm === 'efectivo_bs') {
      setCajaChangeCurrency('Bs');
      setCajaChangeMethod('efectivo_bs');
    } else {
      setCajaChangeCurrency('USD');
      setCajaChangeMethod('efectivo_usd');
    }

    setCajaPaymentRef(session.paymentReference || '');
    setCajaReceiptImage(session.paymentReceiptImage || session.payment?.receiptImage || null);
    setCajaPagoMovilBank(session.payment?.senderBank || '');
    setCajaPagoMovilPhone(session.payment?.senderPhone || '');
    setCajaMixedPayments([]);
    setCajaCashReceivedUSD('');
    setCajaCashReceivedBs('');
    setCajaCashReceivedCOP('');
    setCajaVueltoPhone('');
    setCajaVueltoBank(settings?.pagoMovilBanco || 'Banesco');
    setCajaVueltoIdNumber('');
    setCajaVueltoRef('');
    setCajaChangeAccountId('');
    setCajaChangeMethodId('');
    setCajaChangeMethodName('');
    setCajaAppliedCoupon(null);
    setCajaCouponCode('');
    setCajaCouponError(null);
    setCajaUseClientAbono(false);
    setCajaAppliedAbonoInput('');
    setCajaIncludeService(!isDeliverySession(session) && (settings as any)?.serviceChargeEnabled !== false && (settings as any)?.suggestedTipsEnabled !== false);
    setCajaIncludeIgtf((settings as any)?.igtfEnabled !== false);
    setCajaCrmMode(session.clientId ? 'existing' : 'none');
    setCajaSelectedClientId(session.clientId || '');
    setCajaNewClientName('');
    setCajaNewClientPhone('');
    setCajaNewClientCedula('');
    setCajaCreditAddress('');
    setCajaCreditEmail('');
  };
  
  // Image viewer modal state
  const [viewingReceiptImage, setViewingReceiptImage] = useState<string | null>(null);

  // Stats
  const totalReconciled = validatedSessions.reduce((acc, s) => {
    const isCredit = s.payment?.method === 'credito' || s.paymentMethod === 'credito';
    if (isCredit) return acc;
    return acc + (s.totalAmount || s.pendingPayment?.totalUSD || 0);
  }, 0);

  const isDineInServiceEnabled = (settings as any)?.serviceChargeEnabled !== false && (settings as any)?.suggestedTipsEnabled !== false;
  const totalOpenBalanceUSD = activeSessions.reduce((acc, s) => {
    const base = Number(s.totalAmount || 0);
    if (!isDeliverySession(s) && isDineInServiceEnabled && base > 0) {
      return acc + base + Number((base * (serviceChargePercent / 100)).toFixed(2));
    }
    return acc + base;
  }, 0);

  // Real-time listener for ALL active sessions
  useEffect(() => {
    const q = query(
      collection(db, 'sessions'), 
      where('status', '==', 'active')
    );

    const unsub = onSnapshot(q, (snap) => {
      const allActive = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      setActiveSessions(allActive);
      setIsLoading(false);
    }, (err) => {
      console.error('Error fetching sessions in CajaView:', err);
      setIsLoading(false);
    });

    // Also get ALL completed sessions so shift transactions & history always resolve table/customer/order details
    const qComp = query(
      collection(db, 'sessions'),
      where('status', '==', 'completed')
    );
    const unsubComp = onSnapshot(qComp, (snap) => {
      const allCompleted = snap.docs.map(d => ({ id: d.id, ...d.data() } as any));
      setAllCompletedSessions(allCompleted);
    });

    return () => {
      unsub();
      unsubComp();
    };
  }, []);

  // Filter lists based on states
  const pendingSessions = activeSessions.filter(
    s => s.paymentStatus === 'pending_validation'
  );
  
  const creditSessions = activeSessions.filter(
    s => s.paymentStatus === 'pending_credit_approval'
  );

  const dineInSessions = activeSessions.filter(
    s => s.paymentStatus !== 'pending_validation' && s.paymentStatus !== 'pending_credit_approval' && !isDeliverySession(s)
  );

  const deliveryPickupSessions = activeSessions.filter(
    s => isDeliverySession(s) && s.paymentStatus !== 'pending_credit_approval'
  );

  const completedDeliveriesToday = useMemo(() => {
    return completedSessions.filter(s => isDeliverySession(s));
  }, [completedSessions]);

  const [confirmingSession, setConfirmingSession] = useState<{
    session: any;
    type: 'approve' | 'reject';
  } | null>(null);
  const [rejectionReasonInput, setRejectionReasonInput] = useState('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingSessionId, setProcessingSessionId] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, 4000);
  };

  const processClientCreditDebt = async (creditClientData: {
    clientId?: string;
    nombre: string;
    tlf: string;
    cedula: string;
    direccion: string;
    email: string;
  }, amountToAdd: number): Promise<string | null> => {
    try {
      const clientsRef = collection(db, 'clients');
      
      if (creditClientData.clientId) {
        const clientRef = doc(db, 'clients', creditClientData.clientId);
        const clientSnap = await getDoc(clientRef);
        if (clientSnap.exists()) {
          const currentDebt = clientSnap.data().debt || 0;
          await updateDoc(clientRef, {
            debt: currentDebt + amountToAdd,
            phone: creditClientData.tlf,
            address: creditClientData.direccion,
            cedula: creditClientData.cedula,
            correo: creditClientData.email
          });
          return creditClientData.clientId;
        }
      }

      let foundClientId = '';
      let foundClientDebt = 0;

      if (creditClientData.cedula) {
        const q = query(clientsRef, where('cedula', '==', creditClientData.cedula));
        const qSnap = await getDocs(q);
        if (!qSnap.empty) {
          foundClientId = qSnap.docs[0].id;
          foundClientDebt = qSnap.docs[0].data().debt || 0;
        }
      }

      if (!foundClientId && creditClientData.nombre) {
        const q = query(clientsRef, where('name', '==', creditClientData.nombre));
        const qSnap = await getDocs(q);
        if (!qSnap.empty) {
          foundClientId = qSnap.docs[0].id;
          foundClientDebt = qSnap.docs[0].data().debt || 0;
        }
      }

      if (foundClientId) {
        await updateDoc(doc(db, 'clients', foundClientId), {
          debt: foundClientDebt + amountToAdd,
          phone: creditClientData.tlf,
          address: creditClientData.direccion,
          cedula: creditClientData.cedula,
          correo: creditClientData.email
        });
        return foundClientId;
      } else {
        const newDocRef = await addDoc(clientsRef, {
          name: creditClientData.nombre,
          phone: creditClientData.tlf,
          address: creditClientData.direccion,
          cedula: creditClientData.cedula,
          correo: creditClientData.email,
          debt: amountToAdd,
          sentiment: 'happy',
          notes: 'Registrado automáticamente desde aprobación de crédito',
          createdAt: new Date().toISOString()
        });
        return newDocRef.id;
      }
    } catch (err) {
      console.error('Error updating client debt in CRM:', err);
      return null;
    }
  };

  const executeApprovePayment = async (session: any) => {
    setIsProcessing(true);
    setProcessingSessionId(session.id);
    try {
      const shiftId = activeShift?.id || 'turn_principal';
      const shiftName = activeShift?.shiftName || 'Turno Principal';

      const isDelivery = session.type === 'delivery' || session.type === 'takeout' || session.type === 'pickup' || session.tableId === 'delivery' || session.tableId?.startsWith('delivery') || !!session.deliveryType;
      
      const accounts = (session.accounts && session.accounts.length > 0) ? session.accounts : [{ id: 'default', name: 'Cuenta 1', status: 'active' }];
      const accountId = session.pendingPayment?.accountId || accounts[0]?.id || 'default';
      const paymentMethod = session.pendingPayment?.method || session.paymentMethod || 'pago_movil';
      const paymentRef = session.pendingPayment?.reference || session.paymentReference || 'N/A';
      const totalAmount = Number(session.pendingPayment?.totalUSD ?? session.totalAmount ?? 0);
      const receiptImage = session.pendingPayment?.receiptImage || session.paymentReceiptImage || null;

      // Mark account as paid. If single account or full session payment, mark all accounts paid
      const isSingleOrFullPayment = accounts.length <= 1 || !session.pendingPayment?.accountId || Math.abs((session.totalAmount || totalAmount) - totalAmount) < 0.05;
      const updatedAccounts = accounts.map((acc: any) => (isSingleOrFullPayment || acc.id === accountId) ? { ...acc, status: 'paid' } : acc);
      const allPaid = updatedAccounts.every((acc: any) => acc.status === 'paid');

      // Write audit log
      const reviewerName = currentUser?.name || localStorage.getItem('demo_user_name') || 'Caja';
      const payerName = session.pendingPayment?.creditClient?.nombre || session.customerName || 'Cliente';
      const tableLabel = isDelivery ? 'Delivery / Pickup' : formatTableLabel(session.tableNumber || session.tableId);
      const actionType = paymentMethod === 'credito' ? 'Aprobó crédito' : 'Validó pago';
      await logAction(
        'finance',
        reviewerName,
        `${actionType} (${tableLabel})`,
        `Turno: ${shiftName} - Cliente: ${payerName} - Total: ${formatPrice(totalAmount)} ${activeCurrency} - Método: ${paymentMethod.toUpperCase()}`
      );

      const creditClientData = session.pendingPayment?.creditClient || session.creditClient;
      let resolvedClientId = creditClientData?.clientId || session.pendingPayment?.client?.clientId || session.clientId || null;
      if (paymentMethod === 'credito' && creditClientData) {
        const resId = await processClientCreditDebt(creditClientData, totalAmount);
        if (resId) {
          resolvedClientId = resId;
        }
      }

      // Record transaction
      const mixedPayments = session.pendingPayment?.mixedPayments;
      const pendingRecAcc =
        (session.pendingPayment?.receivedFinanceAccountId
          ? activeFinanceAccounts.find(a => a.id === session.pendingPayment.receivedFinanceAccountId)
          : null)
        || findAccountsForMethod(activeFinanceAccounts, paymentMethod)[0]
        || null;
      const pendingRecId = session.pendingPayment?.receivedFinanceAccountId || pendingRecAcc?.id || undefined;
      const pendingRecName = session.pendingPayment?.receivedFinanceAccountName || pendingRecAcc?.name || undefined;

      const pendingVueltoUSD = Number(session.pendingPayment?.changeGivenUSD ?? session.changeGivenUSD ?? 0);
      const pendingVuelto: VueltoDetails | null = pendingVueltoUSD > 0.005 ? {
        cashReceivedUSD: Number(session.pendingPayment?.cashReceivedUSD ?? session.cashReceivedUSD ?? totalAmount),
        ...(session.pendingPayment?.cashReceivedBs ? { cashReceivedBs: Number(session.pendingPayment.cashReceivedBs) } : {}),
        ...(session.pendingPayment?.cashReceivedCOP ? { cashReceivedCOP: Number(session.pendingPayment.cashReceivedCOP) } : {}),
        changeGivenUSD: pendingVueltoUSD,
        changeGivenBs: Number(session.pendingPayment?.changeGivenBs ?? session.changeGivenBs ?? (pendingVueltoUSD * exchangeRate)),
        changeGivenCOP: Number(session.pendingPayment?.changeGivenCOP ?? session.changeGivenCOP ?? Math.round(pendingVueltoUSD * copRate)),
        changeCurrency: (session.pendingPayment?.changeCurrency ?? session.changeCurrency ?? 'USD') as ChangeCurrency,
        changeMethod: (session.pendingPayment?.changeMethod ?? session.changeMethod ?? 'efectivo_usd') as ChangeMethod,
        exchangeRateUsed: Number(session.pendingPayment?.exchangeRateUsed ?? exchangeRate),
        copRateUsed: Number(session.pendingPayment?.copRateUsed ?? copRate),
        vueltoPagoMovilDetails: session.pendingPayment?.vueltoPagoMovilDetails ?? session.vueltoPagoMovilDetails ?? null,
        ...(pendingRecId ? { receivedFinanceAccountId: pendingRecId, receivedFinanceAccountName: pendingRecName } : {}),
        ...(session.pendingPayment?.changeFinanceAccountId ? {
          changeFinanceAccountId: session.pendingPayment.changeFinanceAccountId,
          changeFinanceAccountName: session.pendingPayment.changeFinanceAccountName
        } : {}),
        ...(session.pendingPayment?.changePaymentMethodId ? {
          changePaymentMethodId: session.pendingPayment.changePaymentMethodId,
          changePaymentMethodName: session.pendingPayment.changePaymentMethodName
        } : {}),
        ...((session.pendingPayment?.abonoClientId || resolvedClientId) && (session.pendingPayment?.changeMethod ?? session.changeMethod) === 'abono_cliente' ? {
          abonoClientId: session.pendingPayment?.abonoClientId || resolvedClientId || undefined,
          abonoClientName: session.pendingPayment?.abonoClientName || payerName,
          abonoAmountUSD: pendingVueltoUSD
        } : {})
      } : null;

      if (paymentMethod === 'mixto' && mixedPayments) {
        for (const mp of mixedPayments) {
          const mpAcc = findAccountsForMethod(activeFinanceAccounts, mp.method)[0] || null;
          await addDoc(collection(db, 'transactions'), {
            sessionId: session.id,
            accountId: accountId,
            shiftId: shiftId,
            shiftName: shiftName,
            amount: mp.amountUSD,
            amountCents: Math.round(mp.amountUSD * 100),
            method: mp.method,
            ...(mpAcc ? { receivedFinanceAccountId: mpAcc.id, receivedFinanceAccountName: mpAcc.name } : {}),
            reference: mp.reference || null,
            timestamp: new Date().toISOString(),
            approvedBy: reviewerName
          }).catch(() => {});
        }
      } else {
        const pendingIsCop = session.pendingPayment?.currency === 'COP' || isCopMethod(paymentMethod, session.pendingPayment?.currency);
        const pendingCopAmount = pendingIsCop ? (Number(session.pendingPayment?.amountCOP) || Math.round(totalAmount * (Number(session.pendingPayment?.copRateUsed) || copRate))) : undefined;
        const pendingCopRate = pendingIsCop ? (Number(session.pendingPayment?.copRateUsed) || copRate) : undefined;
        const approvedTxRef = await addDoc(collection(db, 'transactions'), {
          sessionId: session.id,
          accountId: accountId,
          shiftId: shiftId,
          shiftName: shiftName,
          amount: totalAmount,
          amountCents: Math.round(totalAmount * 100),
          method: paymentMethod,
          currency: session.pendingPayment?.currency || (pendingIsCop ? 'COP' : activeCurrency),
          ...(pendingIsCop ? { amountCOP: pendingCopAmount, copRateUsed: pendingCopRate } : {}),
          ...(pendingRecId ? { receivedFinanceAccountId: pendingRecId, receivedFinanceAccountName: pendingRecName } : {}),
          ...(pendingVuelto ? { ...pendingVuelto } : {}),
          reference: paymentRef !== 'N/A' ? paymentRef : null,
          timestamp: new Date().toISOString(),
          approvedBy: reviewerName,
          ...(resolvedClientId ? { clientId: resolvedClientId, clientName: payerName } : {})
        }).catch(() => null);

        if (approvedTxRef && pendingVuelto) {
          await recordCrossCurrencyVuelto({
            txId: approvedTxRef.id,
            sessionId: session.id,
            paymentMethod,
            totalUSD: totalAmount,
            vuelto: pendingVuelto,
            shiftId,
            registeredBy: reviewerName,
            tableOrClientLabel: `${tableLabel} (${payerName})`,
            activeCurrency
          });
        }
      }

      const pendingIsCopForSession = session.pendingPayment?.currency === 'COP' || isCopMethod(paymentMethod, session.pendingPayment?.currency);
      const pendingCopAmountForSession = pendingIsCopForSession ? (Number(session.pendingPayment?.amountCOP) || Math.round((session.totalAmount || totalAmount) * (Number(session.pendingPayment?.copRateUsed) || copRate))) : undefined;
      const pendingCopRateForSession = pendingIsCopForSession ? (Number(session.pendingPayment?.copRateUsed) || copRate) : undefined;

      const resolvedCedula = creditClientData?.cedula || session.pendingPayment?.client?.cedula || session.customerCedula || '';

      if (isDelivery) {
        // For delivery/pickup orders, validating payment leaves session active so it enters Kitchen KDS & Delivery/Pickup tab in Caja
        await updateDoc(doc(db, 'sessions', session.id), {
          status: 'active',
          paymentStatus: 'validated',
          accounts: updatedAccounts,
          ...(resolvedClientId ? { clientId: resolvedClientId } : {}),
          ...(resolvedCedula ? { customerCedula: resolvedCedula } : {}),
          customerPhone: session.pendingPayment?.creditClient?.tlf || session.pendingPayment?.client?.tlf || session.customerPhone || '',
          customerName: session.pendingPayment?.creditClient?.nombre || session.pendingPayment?.client?.nombre || session.customerName || 'Cliente',
          totalAmount: totalAmount,
          payment: {
            method: paymentMethod,
            reference: paymentRef,
            currency: session.pendingPayment?.currency || (pendingIsCopForSession ? 'COP' : activeCurrency),
            ...(pendingIsCopForSession ? { amountCOP: pendingCopAmountForSession, copRateUsed: pendingCopRateForSession } : {}),
            ...(pendingRecId ? { receivedFinanceAccountId: pendingRecId, receivedFinanceAccountName: pendingRecName } : {}),
            ...(pendingVuelto ? { ...pendingVuelto } : {}),
            totalUSD: session.totalAmount || totalAmount,
            totalBs: (session.totalAmount || totalAmount) * exchangeRate,
            timestamp: new Date().toISOString(),
            receiptImage: receiptImage,
            mixedPayments: mixedPayments || null,
            approvedBy: reviewerName,
            creditClient: session.pendingPayment?.creditClient ? {
              ...session.pendingPayment.creditClient,
              clientId: resolvedClientId
            } : null
          },
          pendingPayment: null
        });
      } else if (allPaid) {
        // Complete the entire session for dine-in tables
        await updateDoc(doc(db, 'sessions', session.id), {
          status: 'completed',
          paymentStatus: 'validated',
          accounts: updatedAccounts,
          ...(resolvedClientId ? { clientId: resolvedClientId } : {}),
          ...(resolvedCedula ? { customerCedula: resolvedCedula } : {}),
          customerPhone: session.pendingPayment?.creditClient?.tlf || session.pendingPayment?.client?.tlf || session.customerPhone || '',
          customerName: session.pendingPayment?.creditClient?.nombre || session.pendingPayment?.client?.nombre || session.customerName || 'Cliente',
          totalAmount: totalAmount,
          payment: {
            method: paymentMethod,
            reference: paymentRef,
            currency: session.pendingPayment?.currency || (pendingIsCopForSession ? 'COP' : activeCurrency),
            ...(pendingIsCopForSession ? { amountCOP: pendingCopAmountForSession, copRateUsed: pendingCopRateForSession } : {}),
            ...(pendingRecId ? { receivedFinanceAccountId: pendingRecId, receivedFinanceAccountName: pendingRecName } : {}),
            ...(pendingVuelto ? { ...pendingVuelto } : {}),
            totalUSD: session.totalAmount || totalAmount,
            totalBs: (session.totalAmount || totalAmount) * exchangeRate,
            timestamp: new Date().toISOString(),
            receiptImage: receiptImage,
            mixedPayments: mixedPayments || null,
            approvedBy: reviewerName,
            creditClient: session.pendingPayment?.creditClient ? {
              ...session.pendingPayment.creditClient,
              clientId: resolvedClientId
            } : null
          },
          pendingPayment: null
        });

        // Free table if dine-in
        if (session.tableId && session.tableId !== 'delivery' && !session.tableId?.startsWith('delivery')) {
          const matchingTable = tables.find(t => t.id === session.tableId || String(t.number) === String(session.tableId) || String(t.number) === String(session.tableNumber));
          if (matchingTable) {
            await updateDoc(doc(db, 'tables', matchingTable.id), { status: 'free' }).catch(() => {});
          }
          await updateDoc(doc(db, 'tables', session.tableId), { status: 'free' }).catch(() => {});
        }
      } else {
        // Splitting bills, some accounts still active
        await updateDoc(doc(db, 'sessions', session.id), {
          accounts: updatedAccounts,
          paymentStatus: null, // cleared for next billing action
          pendingPayment: null
        });

        if (session.tableId && session.tableId !== 'delivery' && !session.tableId?.startsWith('delivery')) {
          await updateDoc(doc(db, 'tables', session.tableId), { status: 'occupied' }).catch(() => {});
        }
      }

      // If it is a delivery/pickup session, push orders to kitchen (ready + deduct stock if direct_print, pending if KDS)
      if (isDelivery) {
        const isDirectPrint = (settings as any)?.kitchenMode === 'direct_print' || localStorage.getItem('kitchenMode') === 'direct_print';
        const targetStatus = isDirectPrint ? 'ready' : 'pending';
        
        const accountsToUpdate = accounts.length > 0 ? accounts : [{ id: 'default' }];
        let allItemsToPrint: any[] = [];

        for (const acc of accountsToUpdate) {
          const accId = acc.id || 'default';
          const ordersRef = collection(db, 'sessions', session.id, 'accounts', accId, 'orders');
          const orderSnaps = await getDocs(ordersRef).catch(() => ({ docs: [] } as any));
          
          if (orderSnaps.docs && orderSnaps.docs.length > 0) {
            for (const orderDoc of orderSnaps.docs) {
              const oData = orderDoc.data();
              // Do not revert orders that were already prepared or delivered
              if (oData.status === 'ready' || oData.status === 'delivered') continue;

              let deductedNow = Boolean(oData.inventoryDeducted);
              if (isDirectPrint && !deductedNow && oData.menuItemId) {
                try {
                  await inventoryService.deductIngredients(
                    oData.menuItemId,
                    Number(oData.quantity || 1),
                    oData.excludedIngredientIds || [],
                    oData.extras || [],
                    oData.variantId || undefined,
                    oData.customOptions || [],
                    {
                      source: 'Caja',
                      sessionId: session.id,
                      itemName: oData.rawItemName || oData.itemName || oData.name || undefined
                    }
                  );
                  deductedNow = true;
                } catch (invErr) {
                  console.warn('Caja direct print inventory deduction warning:', invErr);
                }
              }

              await updateDoc(doc(db, 'sessions', session.id, 'accounts', accId, 'orders', orderDoc.id), {
                status: targetStatus,
                ...(deductedNow ? { inventoryDeducted: true } : {})
              }).catch(() => {});
            }

            const itemsFromAcc = orderSnaps.docs.map((d: any) => {
              const data = d.data();
              return {
                itemName: data.name || data.itemName || 'Platillo',
                variantName: data.variantName || undefined,
                quantity: data.quantity || 1,
                note: data.notes || data.note || '',
                excludedIngredients: data.excludedIngredients || [],
                extras: data.extras || [],
                customOptions: Array.isArray(data.customOptions)
                  ? data.customOptions.map((co: any) => ({ groupName: co.groupName, name: co.name }))
                  : undefined
              };
            });
            allItemsToPrint = [...allItemsToPrint, ...itemsFromAcc];
          }
        }

        // Auto-print thermal kitchen ticket if direct print mode or autoPrint is active
        if ((isDirectPrint || (settings as any)?.autoPrintKitchenTicket !== false) && allItemsToPrint.length > 0) {
          try {
            printKitchenTicket({
              tableName: `DELIVERY/LLEVAR: ${session.customerName || 'Cliente'}`,
              waiterName: currentUser?.name || localStorage.getItem('demo_user_name') || 'Caja',
              timestamp: new Date().toISOString(),
              items: allItemsToPrint,
              paperWidth: (settings as any)?.kitchenPaperWidth || '80mm',
              restaurantName: (settings as any)?.restaurantName || 'BISTROFLOW'
            });
          } catch (printErr) {
            console.warn('Silent kitchen ticket print fail:', printErr);
          }
        }
      }

      setConfirmingSession(null);
      playCashSound();
      showToast('✅ Pago validado con éxito. Transacción guardada.');

      // Open customer printable receipt ticket immediately after validating payment
      const paidSessionSnapshot = {
        ...session,
        status: 'completed',
        paymentStatus: 'validated',
        customerName: session.pendingPayment?.creditClient?.nombre || session.pendingPayment?.client?.nombre || session.customerName || 'Cliente',
        customerPhone: session.pendingPayment?.creditClient?.tlf || session.pendingPayment?.client?.tlf || session.customerPhone || '',
        totalAmount: session.totalAmount || totalAmount,
        payment: {
          method: paymentMethod,
          reference: paymentRef,
          ...(pendingVuelto ? { ...pendingVuelto } : {}),
          totalUSD: session.totalAmount || totalAmount,
          timestamp: new Date().toISOString(),
          approvedBy: reviewerName,
          creditClient: session.pendingPayment?.creditClient || null
        }
      };
      openReceiptTicketForSession(paidSessionSnapshot);
    } catch (err) {
      console.error('Error validating payment:', err);
      playErrorSound();
      showToast('❌ Error al validar el pago.');
    } finally {
      setIsProcessing(false);
      setProcessingSessionId(null);
    }
  };

  const executeRejectPayment = async (session: any) => {
    setIsProcessing(true);
    setProcessingSessionId(session.id);
    try {
      const isDelivery = session.type === 'delivery' || session.type === 'takeout' || session.type === 'pickup' || session.tableId === 'delivery' || session.tableId?.startsWith('delivery') || !!session.deliveryType;

      // Write audit log
      const reviewerName = currentUser?.name || localStorage.getItem('demo_user_name') || 'Caja';
      const payerName = session.customerName || 'Cliente';
      const tableLabel = isDelivery ? 'Delivery / Pickup' : formatTableLabel(session.tableNumber || session.tableId);
      const reasonStr = rejectionReasonInput || 'Pago rechazado por caja';
      const totalAmount = session.pendingPayment?.totalUSD || session.totalAmount || 0;
      await logAction(
        'finance',
        reviewerName,
        `Rechazó pago (${tableLabel})`,
        `Cliente: ${payerName} - Total: ${formatPrice(totalAmount)} ${activeCurrency} - Razón: ${reasonStr}`
      );

      if (isDelivery) {
        await updateDoc(doc(db, 'sessions', session.id), {
          paymentStatus: 'rejected',
          status: 'completed', // Closes the session
          rejectionReason: rejectionReasonInput || 'Pago no verificado'
        });

        const accounts = (session.accounts && session.accounts.length > 0) ? session.accounts : [{ id: 'default' }];
        for (const acc of accounts) {
          const accId = acc.id || 'default';
          const ordersRef = collection(db, 'sessions', session.id, 'accounts', accId, 'orders');
          const orderSnaps = await getDocs(ordersRef).catch(() => ({ docs: [] } as any));

          if (orderSnaps.docs) {
            const promises = orderSnaps.docs.map((orderDoc: any) => {
              return updateDoc(doc(db, 'sessions', session.id, 'accounts', accId, 'orders', orderDoc.id), {
                status: 'rejected'
              }).catch(() => {});
            });
            await Promise.all(promises);
          }
        }
      } else {
        // Dine-in: just clear the pending payment and restore occupied status
        await updateDoc(doc(db, 'sessions', session.id), {
          paymentStatus: null,
          pendingPayment: null,
          rejectionReason: rejectionReasonInput || 'Pago rechazado por caja'
        });

        if (session.tableId && session.tableId !== 'delivery' && !session.tableId?.startsWith('delivery')) {
          await updateDoc(doc(db, 'tables', session.tableId), { status: 'occupied' }).catch(() => {});
        }
      }

      setConfirmingSession(null);
      setRejectionReasonInput('');
      playErrorSound();
      showToast('❌ Pago rechazado y notificado.');
    } catch (err) {
      console.error('Error rejecting payment:', err);
      playErrorSound();
      showToast('❌ Error al rechazar el pago.');
    } finally {
      setIsProcessing(false);
      setProcessingSessionId(null);
    }
  };

  const handleMarkDeliveryAsDelivered = async (sessionToDeliver: any) => {
    // If order has not been validated/paid, it MUST be declared in cash register before finishing
    if (sessionToDeliver.paymentStatus !== 'validated') {
      handleStartCajaPayment(sessionToDeliver);
      return;
    }

    try {
      const ordersRef = collection(db, 'sessions', sessionToDeliver.id, 'accounts', 'default', 'orders');
      const orderSnaps = await getDocs(ordersRef).catch(() => ({ docs: [] } as any));
      const existingTotal = Number(sessionToDeliver.payment?.totalUSD || sessionToDeliver.totalAmount || 0);
      let calculatedTotal = existingTotal;
      if (calculatedTotal <= 0 && orderSnaps.docs && orderSnaps.docs.length > 0) {
        calculatedTotal = orderSnaps.docs.reduce((sum: number, d: any) => {
          const dat = d.data();
          return sum + ((dat.price || 0) * (dat.quantity || 1));
        }, 0);
      }
      
      await updateDoc(doc(db, 'sessions', sessionToDeliver.id), {
        status: 'completed',
        paymentStatus: 'validated',
        'payment.totalUSD': calculatedTotal,
        'payment.timestamp': sessionToDeliver.payment?.timestamp || new Date().toISOString()
      });

      if (orderSnaps.docs && orderSnaps.docs.length > 0) {
        const promises = orderSnaps.docs.map((orderDoc: any) => {
          return updateDoc(doc(db, 'sessions', sessionToDeliver.id, 'accounts', 'default', 'orders', orderDoc.id), {
            status: 'delivered'
          }).catch(() => {});
        });
        await Promise.all(promises);
      }

      if (viewingDeliveryOrder?.id === sessionToDeliver.id) {
        setViewingDeliveryOrder(null);
      }
      playSuccessSound();
      showToast('✅ Pedido de delivery/pickup marcado como entregado y finalizado.');
    } catch (err) {
      console.error('Error closing delivery session:', err);
      showToast('❌ Error al marcar como entregado.');
    }
  };

  // Cancel open dine-in table or delivery/pickup order in Caja (restores inventory + voids payment if any + frees table)
  const executeCancelSessionInCaja = async () => {
    if (!cancellingSessionModal) return;
    const { session, reason } = cancellingSessionModal;
    const cleanReason = reason.trim();
    if (!cleanReason) {
      showToast('Indica el motivo de la anulación antes de confirmar.');
      return;
    }

    setCancellingSessionModal(prev => (prev ? { ...prev, isSubmitting: true } : null));
    const reviewerName = currentUser?.name || localStorage.getItem('demo_user_name') || 'Caja / Admin';
    const nowIso = new Date().toISOString();
    const isDel = isDeliverySession(session);
    const labelTarget = isDel
      ? `Pedido #${session.orderNumber || session.id.slice(-4).toUpperCase()} (${session.customerName || 'Cliente'})`
      : formatTableLabel(session.tableNumber || session.tableId);

    try {
      const accIds: string[] = [];
      if (Array.isArray(session.accounts)) {
        session.accounts.forEach((a: any) => {
          if (a?.id && !accIds.includes(a.id)) accIds.push(a.id);
        });
      }
      if (!accIds.includes('default')) accIds.push('default');

      // 1. Cancel all orders in subcollections & restore any deducted inventory idempotently
      let restoredCount = 0;
      try {
        const restoreRes = await inventoryService.restoreSessionOrdersAndInventory(
          session.id,
          accIds,
          `Anulación Caja: ${labelTarget}`
        );
        restoredCount = restoreRes.restoredIngredientsCount;
      } catch (invErr) {
        console.error('Error restoring inventory on Caja cancel:', invErr);
      }

      // 2. If the session already had paid transaction(s), void them and write immutable reversal entries
      const sessionPaidTxs = allTransactions.filter(tx => tx.sessionId === session.id && !tx.voided);
      for (const tx of sessionPaidTxs) {
        await updateDoc(doc(db, 'transactions', tx.id), {
          voided: true,
          voidedAt: nowIso,
          voidReason: cleanReason,
          voidedBy: reviewerName
        }).catch(() => {});

        const existingRev = await getDocs(
          query(collection(db, 'finance_entries'), where('reversedTransactionId', '==', tx.id))
        );
        if (existingRev.empty) {
          const origInvoice = tx.fiscalInvoice || `F-${String(tx.id).slice(0, 6).toUpperCase()}`;
          await addDoc(collection(db, 'finance_entries'), {
            type: 'expense',
            category: 'Anulación / Reverso',
            amount: Number(tx.amount || 0),
            description: `Nota de Crédito / Anulación ${labelTarget} (${origInvoice}) — Motivo: ${cleanReason}`,
            timestamp: nowIso,
            paymentMethod: tx.method || 'cash',
            ...(tx.receivedFinanceAccountId || tx.financeAccountId
              ? { financeAccountId: tx.receivedFinanceAccountId || tx.financeAccountId }
              : {}),
            ...(tx.accountId ? { accountId: tx.accountId } : {}),
            sessionId: session.id,
            reversedSessionId: session.id,
            isFiscal: true,
            fiscalDocType: '03',
            affectedDoc: origInvoice,
            fiscalInvoice: `NC-${origInvoice}`,
            taxRate: 16,
            taxAmount: Number(tx.amount || 0) * (16 / 116),
            reversedEntryId: `sale-${tx.id}`,
            reversedTransactionId: tx.id,
            voidReason: cleanReason
          });
        }
      }

      // 3. Cancel session doc & free table if dine-in
      await updateDoc(doc(db, 'sessions', session.id), {
        status: 'cancelled',
        cancelledAt: nowIso,
        cancelReason: cleanReason,
        cancelledBy: reviewerName,
        ...(sessionPaidTxs.length > 0 ? { paymentStatus: 'voided' } : {})
      });

      if (!isDel && session.tableId) {
        const remainingActiveOnTable = activeSessions.some(
          s => s.id !== session.id && s.tableId === session.tableId && s.status === 'active'
        );
        if (!remainingActiveOnTable) {
          await updateDoc(doc(db, 'tables', session.tableId), { status: 'free' }).catch(() => {});
        }
      }

      await logAction(
        'order',
        reviewerName,
        isDel ? 'Anuló Pedido Delivery/Pickup' : 'Anuló Comanda / Liberó Mesa',
        `${labelTarget} — Motivo: ${cleanReason}${restoredCount > 0 ? ` (${restoredCount} insumos devueltos a stock)` : ''}`
      );

      playSuccessSound();
      setCancellingSessionModal(null);
      if (viewingDeliveryOrder?.id === session.id) setViewingDeliveryOrder(null);
      showToast(
        `✅ ${labelTarget} ${isDel ? 'anulado' : 'anulada'}${
          restoredCount > 0
            ? ` · Stock devuelto (${restoredCount} ${restoredCount === 1 ? 'insumo' : 'insumos'})`
            : ''
        }.`
      );
    } catch (err) {
      console.error('Error cancelling session in Caja:', err);
      playErrorSound();
      setCancellingSessionModal(prev => (prev ? { ...prev, isSubmitting: false } : null));
      showToast('❌ No se pudo anular el pedido/mesa.');
    }
  };

  const handleConfirmCajaPayment = async () => {
    if (!cajaPayingSession || isSubmittingCajaPayment) return;
    if (!activeShift) {
      playErrorSound();
      showToast('⚠️ Operación Bloqueada: Abre un turno de caja antes de registrar cobros.');
      return;
    }

    const isCreditSelected = cajaPaymentMethod === 'credito' || normalizeMethodCode(cajaPaymentMethod) === 'credito';
    const isMixedSelected = cajaPaymentMethod === 'mixto';
    const totalUSD = cajaPayingTotalUSD;
    const selectedCrmObj = (cajaCrmMode === 'existing' && cajaSelectedClientId)
      ? clientsList.find(c => c.id === cajaSelectedClientId)
      : null;
    const availAbono = Math.max(0, Number(selectedCrmObj?.creditBalance || 0));
    const appliedAbonoUSD = (cajaUseClientAbono && selectedCrmObj && availAbono > 0 && !isCreditSelected && !isMixedSelected)
      ? Math.min(availAbono, totalUSD, Math.max(0, Number(cajaAppliedAbonoInput) || 0))
      : 0;
    const remainingToPayUSD = Math.max(0, Number((totalUSD - appliedAbonoUSD).toFixed(2)));
    const isFullAbonoCoverage = appliedAbonoUSD > 0 && remainingToPayUSD <= 0.005;

    const normCajaMethod = normalizeMethodCode(cajaPaymentMethod);
    const configuredMethod = availableCajaPaymentMethods.find((m: any) => m.id === cajaPaymentMethod);
    const igtfGloballyEnabled = (settings as any)?.igtfEnabled !== false;

    // Validate mixed payment split if selected
    const normalizedMixedLegs = isMixedSelected
      ? cajaMixedPayments.map(leg => {
          const legAmt = Math.max(0, Number(leg.amountUSD) || 0);
          const legMeta = availableCajaPaymentMethods.find((m: any) => m.id === leg.method);
          const legNorm = normalizeMethodCode(leg.method);
          const legCurr: 'Bs' | 'USD' | 'COP' =
            legMeta?.currency === 'COP' || legNorm === 'pesos_cop'
              ? 'COP'
              : (legMeta?.currency === 'VES' || legMeta?.currency === 'Bs' || ['pago_movil', 'punto', 'efectivo_bs', 'bank_transfer'].includes(legNorm))
                ? 'Bs'
                : 'USD';
          const legRequiresRef = legMeta
            ? Boolean(legMeta.requiresReference)
            : ['pago_movil', 'punto', 'zelle', 'bank_transfer'].includes(legNorm);
          const legIgtf = (cajaIncludeIgtf && igtfGloballyEnabled && isIgtfEligibleMethod(leg.method, legCurr, legMeta))
            ? Number((legAmt * 0.03).toFixed(2))
            : 0;
          return {
            ...leg,
            amountNum: legAmt,
            meta: legMeta,
            norm: legNorm,
            currency: legCurr,
            requiresReference: legRequiresRef,
            igtfAmount: legIgtf
          };
        })
      : [];

    if (isMixedSelected) {
      if (normalizedMixedLegs.length < 2) {
        showToast('⚠️ Pago Mixto requiere al menos 2 métodos de pago.');
        return;
      }
      const sumMixed = normalizedMixedLegs.reduce((s, l) => s + l.amountNum, 0);
      if (Math.abs(sumMixed - totalUSD) > 0.02) {
        showToast(`⚠️ La suma del Pago Mixto (${formatPrice(sumMixed)}) debe coincidir con el total (${formatPrice(totalUSD)}).`);
        return;
      }
      const missingRefLeg = normalizedMixedLegs.find(l => l.amountNum > 0 && l.requiresReference && !l.reference.trim());
      if (missingRefLeg) {
        showToast(`⚠️ Ingresa el Nº de referencia para ${missingRefLeg.meta?.name || missingRefLeg.method}.`);
        return;
      }
    }

    // Compute 3% IGTF for foreign currency payments (Divisa Cash, COP, Zelle) or sum per-leg for Pago Mixto
    const isIgtfEligible = !isFullAbonoCoverage && !isCreditSelected && !isMixedSelected && isIgtfEligibleMethod(cajaPaymentMethod, cajaPaymentCurrency, configuredMethod);
    const igtfAmountUSD = isMixedSelected
      ? Number(normalizedMixedLegs.reduce((s, l) => s + l.igtfAmount, 0).toFixed(2))
      : (isIgtfEligible && cajaIncludeIgtf && igtfGloballyEnabled)
        ? Number((remainingToPayUSD * 0.03).toFixed(2))
        : 0;
    const totalDueWithIgtfUSD = Number((remainingToPayUSD + igtfAmountUSD).toFixed(2));

    if (isCreditSelected) {
      const hasExisting = cajaCrmMode === 'existing' && Boolean(selectedCrmObj);
      const hasNew = cajaCrmMode === 'new' && Boolean(cajaNewClientName.trim() && cajaNewClientPhone.trim() && cajaNewClientCedula.trim());
      if (!hasExisting && !hasNew) {
        showToast('⚠️ Para Crédito (CxC), selecciona un cliente registrado o completa Nombre, Teléfono y Cédula.');
        return;
      }
      if (hasExisting && (!selectedCrmObj.name && !selectedCrmObj.nombre)) {
        showToast('⚠️ El cliente seleccionado no tiene un nombre válido en el CRM.');
        return;
      }
    }

    const isDigital = !isFullAbonoCoverage && !isCreditSelected && !isMixedSelected && (configuredMethod
      ? configuredMethod.requiresReference
      : (normCajaMethod === 'pago_movil' || normCajaMethod === 'punto' || normCajaMethod === 'zelle' || normCajaMethod === 'bank_transfer'));
    if (isDigital && !cajaPaymentRef.trim()) {
      showToast('⚠️ Por favor ingresa el número de referencia bancaria.');
      return;
    }

    setIsSubmittingCajaPayment(true);
    try {
      const shiftId = activeShift?.id || 'turn_principal';
      const shiftName = activeShift?.shiftName || 'Turno Principal';
      const reviewerName = currentUser?.name || localStorage.getItem('demo_user_name') || 'Caja';
      const isDelivery = isDeliverySession(cajaPayingSession);
      
      const payerName = cajaCrmMode === 'new' && cajaNewClientName.trim()
        ? cajaNewClientName.trim()
        : cajaCrmMode === 'existing' && cajaSelectedClientId
          ? (clientsList.find(c => c.id === cajaSelectedClientId)?.name || clientsList.find(c => c.id === cajaSelectedClientId)?.nombre || cajaPayingSession.customerName || 'Cliente')
          : (cajaPayingSession.customerName || cajaPayingSession.accounts?.[0]?.name || 'Cliente');

      const totalBs = totalDueWithIgtfUSD * exchangeRate;
      const isCopPayment = !isCreditSelected && (cajaPaymentCurrency === 'COP' || normCajaMethod === 'pesos_cop' || configuredMethod?.currency === 'COP');
      const amountCOP = isCopPayment ? Math.round(toCOP(totalDueWithIgtfUSD)) : undefined;

      const recUsdNum = Number(cajaCashReceivedUSD) || 0;
      const recBsNum = Number(cajaCashReceivedBs) || 0;
      const recCopNum = Math.round(Number(cajaCashReceivedCOP) || 0);

      if (!isFullAbonoCoverage && !isCreditSelected && normCajaMethod === 'cash' && recUsdNum > 0 && recUsdNum < totalDueWithIgtfUSD - 0.01) {
        alert(`El efectivo recibido (${formatPrice(recUsdNum)}) es menor al monto total a cobrar (${formatPrice(totalDueWithIgtfUSD)}).`);
        setIsSubmittingCajaPayment(false);
        return;
      }
      if (!isFullAbonoCoverage && !isCreditSelected && normCajaMethod === 'efectivo_bs' && recBsNum > 0 && recBsNum < totalBs - 0.5) {
        alert(`El efectivo Bs. recibido (Bs. ${recBsNum.toFixed(2)}) es menor al monto a cobrar (Bs. ${totalBs.toFixed(2)}).`);
        setIsSubmittingCajaPayment(false);
        return;
      }
      if (!isFullAbonoCoverage && !isCreditSelected && isCopPayment && recCopNum > 0 && recCopNum < Math.round(toCOP(totalDueWithIgtfUSD)) - 50) {
        alert(`El monto COP recibido (${formatCOP(recCopNum)}) es menor al monto a cobrar (${formatCOP(toCOP(totalDueWithIgtfUSD))}).`);
        setIsSubmittingCajaPayment(false);
        return;
      }

      const rawExcessUSD =
        !isCreditSelected && normCajaMethod === 'cash' && recUsdNum > totalDueWithIgtfUSD + 0.005
          ? recUsdNum - totalDueWithIgtfUSD
          : !isCreditSelected && normCajaMethod === 'efectivo_bs' && recBsNum > totalBs + 0.5
            ? (recBsNum - totalBs) / (exchangeRate > 0 ? exchangeRate : 1)
            : !isCreditSelected && isCopPayment && recCopNum > Math.round(toCOP(totalDueWithIgtfUSD)) + 50
              ? (recCopNum - Math.round(toCOP(totalDueWithIgtfUSD))) / (copRate > 0 ? copRate : 4000)
              : 0;

      // Resolve or create CRM client BEFORE buildVueltoDetails or Credit processing
      let finalClientId = cajaSelectedClientId || cajaPayingSession.clientId || null;
      if (isCreditSelected) {
        const creditClientPayload = {
          clientId: cajaCrmMode === 'existing' ? (cajaSelectedClientId || undefined) : undefined,
          nombre: cajaCrmMode === 'existing' && selectedCrmObj ? (selectedCrmObj.name || selectedCrmObj.nombre || payerName) : cajaNewClientName.trim(),
          tlf: (cajaCrmMode === 'existing' && selectedCrmObj ? selectedCrmObj.phone : cajaNewClientPhone.trim()) || '',
          cedula: (cajaCrmMode === 'existing' && selectedCrmObj ? selectedCrmObj.cedula : cajaNewClientCedula.trim()) || '',
          direccion: (cajaCrmMode === 'existing' && selectedCrmObj ? selectedCrmObj.address : cajaCreditAddress.trim()) || '',
          email: (cajaCrmMode === 'existing' && selectedCrmObj ? selectedCrmObj.correo : cajaCreditEmail.trim()) || ''
        };

        const canApproveCreditDirectly = currentUser?.role === 'admin' || (settings as any)?.allowCashierCreditApproval !== false;
        if (!canApproveCreditDirectly) {
          await updateDoc(doc(db, 'sessions', cajaPayingSession.id), {
            paymentStatus: 'pending_credit_approval',
            customerName: creditClientPayload.nombre,
            customerPhone: creditClientPayload.tlf,
            customerCedula: creditClientPayload.cedula,
            ...(creditClientPayload.clientId ? { clientId: creditClientPayload.clientId } : {}),
            totalAmount: totalUSD,
            pendingPayment: {
              accountId: 'default',
              method: 'credito',
              totalUSD,
              totalBs: totalUSD * exchangeRate,
              tipUSD: cajaPayingBreakdown.serviceUSD,
              timestamp: new Date().toISOString(),
              creditClient: creditClientPayload
            }
          });
          await logAction('finance', reviewerName, 'Solicitó crédito desde Caja', `${isDelivery ? 'Delivery' : formatTableLabel(cajaPayingSession.tableNumber || cajaPayingSession.tableId)} - Cliente: ${creditClientPayload.nombre} - ${formatPrice(totalUSD)}`);
          playSuccessSound();
          showToast('ℹ️ Solicitud de crédito enviada a aprobación de Administrador.');
          setCajaPayingSession(null);
          setIsSubmittingCajaPayment(false);
          return;
        }

        const updatedClientId = await processClientCreditDebt(creditClientPayload, remainingToPayUSD);
        if (updatedClientId) {
          finalClientId = updatedClientId;
        }

        const accounts = cajaPayingSession.accounts || [{ id: 'default', name: 'Cuenta 1' }];
        const paidAccounts = accounts.map((a: any) => ({ ...a, status: 'paid' }));

        await updateDoc(doc(db, 'sessions', cajaPayingSession.id), {
          status: 'completed',
          paymentStatus: 'validated',
          paymentMethod: 'credito',
          paymentReference: 'CREDITO-CRM',
          customerName: creditClientPayload.nombre,
          customerPhone: creditClientPayload.tlf,
          customerCedula: creditClientPayload.cedula,
          clientId: finalClientId,
          accounts: paidAccounts,
          totalAmount: totalUSD,
          payment: {
            method: 'credito',
            reference: 'CREDITO-CRM',
            currency: 'USD',
            totalUSD,
            totalBs: totalUSD * exchangeRate,
            tipUSD: cajaPayingBreakdown.serviceUSD,
            timestamp: new Date().toISOString(),
            approvedBy: reviewerName,
            creditClient: { ...creditClientPayload, clientId: finalClientId }
          }
        });

        if (!isDelivery && cajaPayingSession.tableId) {
          const matchingTables = tables.filter(t => t.id === cajaPayingSession.tableId || String(t.number) === String(cajaPayingSession.tableNumber));
          for (const mt of matchingTables) {
            await updateDoc(doc(db, 'tables', mt.id), { status: 'free' }).catch(() => {});
          }
          await updateDoc(doc(db, 'tables', cajaPayingSession.tableId), { status: 'free' }).catch(() => {});
        }

        for (const acc of accounts) {
          const oRef = collection(db, 'sessions', cajaPayingSession.id, 'accounts', acc.id || 'default', 'orders');
          const oSnap = await getDocs(oRef).catch(() => ({ docs: [] } as any));
          if (oSnap.docs?.length) {
            await Promise.all(
              oSnap.docs.map((od: any) =>
                updateDoc(doc(db, 'sessions', cajaPayingSession.id, 'accounts', acc.id || 'default', 'orders', od.id), { status: 'delivered' }).catch(() => {})
              )
            );
          }
        }

        await logAction('finance', reviewerName, 'Crédito otorgado desde Caja (CxC)', `Cliente: ${creditClientPayload.nombre} - Monto: ${formatPrice(remainingToPayUSD)}`);
        playCashSound();
        showToast(`✅ Crédito aprobado por ${formatPrice(remainingToPayUSD)} cargado a CxC de ${creditClientPayload.nombre}.`);
        const completedCreditSession = {
          ...cajaPayingSession,
          status: 'completed',
          paymentStatus: 'validated',
          paymentMethod: 'credito',
          paymentReference: 'CREDITO-CRM',
          customerName: creditClientPayload.nombre,
          customerCedula: creditClientPayload.cedula,
          clientId: finalClientId,
          accounts: paidAccounts,
          totalAmount: totalUSD,
          payment: {
            method: 'credito',
            reference: 'CREDITO-CRM',
            currency: 'USD',
            totalUSD,
            totalBs: totalUSD * exchangeRate,
            tipUSD: cajaPayingBreakdown.serviceUSD,
            timestamp: new Date().toISOString(),
            approvedBy: reviewerName,
            creditClient: { ...creditClientPayload, clientId: finalClientId }
          }
        };
        setCajaPayingSession(null);
        if (viewingDeliveryOrder?.id === cajaPayingSession.id) {
          setViewingDeliveryOrder(null);
        }
        openReceiptTicketForSession(completedCreditSession);
        setIsSubmittingCajaPayment(false);
        return;
      }

      if (cajaCrmMode === 'new' && cajaNewClientName.trim()) {
        try {
          const clientRef = await addDoc(collection(db, 'clients'), {
            name: cajaNewClientName.trim(),
            phone: cajaNewClientPhone.trim(),
            cedula: cajaNewClientCedula.trim(),
            createdAt: new Date().toISOString(),
            totalSpent: totalUSD,
            totalOrders: 1,
            notes: 'Registrado desde Caja'
          });
          finalClientId = clientRef.id;
        } catch (e) {
          console.error('Error saving new client:', e);
        }
      }

      if (!isFullAbonoCoverage && rawExcessUSD > 0.005 && cajaChangeMethod === 'abono_cliente' && !finalClientId) {
        alert('Para abonar el vuelto como Saldo a Favor, selecciona o registra primero el cliente en Control de Cliente (CRM).');
        setIsSubmittingCajaPayment(false);
        return;
      }

      const recAccObj = activeFinanceAccounts.find(a => a.id === cajaReceivedAccountId)
        || findAccountsForMethod(activeFinanceAccounts, cajaPaymentMethod, configuredMethod)[0]
        || null;
      const chgAccObj = cajaChangeAccountId ? (activeFinanceAccounts.find(a => a.id === cajaChangeAccountId) || null) : null;

      const cajaVuelto = (!isFullAbonoCoverage && (normCajaMethod === 'cash' || normCajaMethod === 'efectivo_bs' || isCopPayment))
        ? buildVueltoDetails({
            paymentMethod: normCajaMethod,
            methodCurrency: isCopPayment ? 'COP' : cajaPaymentCurrency,
            totalUSD: totalDueWithIgtfUSD,
            cashReceivedUSD: recUsdNum,
            cashReceivedBs: recBsNum,
            cashReceivedCOP: recCopNum,
            changeCurrency: cajaChangeCurrency,
            changeMethod: cajaChangeMethod,
            exchangeRate,
            copRate,
            receivedFinanceAccountId: recAccObj?.id,
            receivedFinanceAccountName: recAccObj?.name,
            changeFinanceAccountId: chgAccObj?.id,
            changeFinanceAccountName: chgAccObj?.name,
            changePaymentMethodId: cajaChangeMethodId || undefined,
            changePaymentMethodName: cajaChangeMethodName || undefined,
            abonoClientId: cajaChangeMethod === 'abono_cliente' ? (finalClientId || undefined) : undefined,
            abonoClientName: cajaChangeMethod === 'abono_cliente' ? payerName : undefined,
            vueltoPagoMovilDetails: (cajaChangeMethod === 'pago_movil_vuelto' || cajaChangeMethod === 'transferencia_vuelto' || cajaChangeMethod === 'custom_vuelto')
              ? {
                  phone: cajaVueltoPhone.trim(),
                  bank: cajaVueltoBank,
                  idNumber: cajaVueltoIdNumber.trim(),
                  reference: cajaVueltoRef.trim()
                }
              : null
          })
        : null;

      const targetLabelForVuelto = isDelivery
        ? `Delivery (${payerName})`
        : `${formatTableLabel(cajaPayingSession.tableNumber || cajaPayingSession.tableId)} (${payerName})`;

      // 1. If CRM Saldo a Favor was applied, deduct atomically & record 'saldo_favor' transaction
      if (appliedAbonoUSD > 0 && finalClientId) {
        const abonoTxRef = doc(collection(db, 'transactions'));
        await redeemClientAbono({
          txId: abonoTxRef.id,
          clientId: finalClientId,
          clientName: payerName,
          amountUSD: appliedAbonoUSD,
          sessionId: cajaPayingSession.id,
          registeredBy: reviewerName,
          tableOrClientLabel: targetLabelForVuelto
        });

        await setDoc(abonoTxRef, {
          sessionId: cajaPayingSession.id,
          accountId: 'default',
          shiftId,
          shiftName,
          amount: appliedAbonoUSD,
          amountCents: Math.round(appliedAbonoUSD * 100),
          method: 'saldo_favor',
          currency: 'USD',
          reference: 'SALDO-FAVOR-CRM',
          timestamp: new Date().toISOString(),
          approvedBy: reviewerName,
          clientName: payerName,
          clientId: finalClientId,
          abonoClientId: finalClientId,
          abonoAmountUSD: appliedAbonoUSD
        });
      }

      // 2. If remaining > 0, record transaction(s) & cross-currency vuelto
      if (isMixedSelected) {
        for (const leg of normalizedMixedLegs) {
          if (leg.amountNum <= 0.004) continue;
          const legAccObj = activeFinanceAccounts.find(a => a.id === leg.accountId)
            || findAccountsForMethod(activeFinanceAccounts, leg.method, leg.meta)[0]
            || null;
          const legIsCop = leg.currency === 'COP' || leg.norm === 'pesos_cop';
          await addDoc(collection(db, 'transactions'), {
            sessionId: cajaPayingSession.id,
            accountId: 'default',
            shiftId,
            shiftName,
            amount: leg.amountNum,
            amountCents: Math.round(leg.amountNum * 100),
            ...(leg.igtfAmount > 0 ? { igtfAmount: leg.igtfAmount, totalWithIgtfUSD: Number((leg.amountNum + leg.igtfAmount).toFixed(2)) } : {}),
            ...(leg.norm === 'efectivo_bs' ? { amountBs: Number((leg.amountNum * exchangeRate).toFixed(2)) } : {}),
            ...(legIsCop ? { amountCOP: Math.round(toCOP(leg.amountNum + leg.igtfAmount)), copRateUsed: copRate } : {}),
            ...(legAccObj ? { receivedFinanceAccountId: legAccObj.id, receivedFinanceAccountName: legAccObj.name } : {}),
            ...(leg.norm === 'pago_movil' && leg.senderBank ? { senderBank: leg.senderBank } : {}),
            ...(leg.norm === 'pago_movil' && leg.senderPhone ? { senderPhone: leg.senderPhone.trim() } : {}),
            method: leg.method,
            currency: leg.currency,
            reference: leg.reference.trim() || null,
            receiptImage: cajaReceiptImage || null,
            isMixedPart: true,
            timestamp: new Date().toISOString(),
            approvedBy: reviewerName,
            clientName: payerName,
            clientId: finalClientId
          });
        }
      } else if (remainingToPayUSD > 0.005) {
        const cajaTxRef = await addDoc(collection(db, 'transactions'), {
          sessionId: cajaPayingSession.id,
          accountId: 'default',
          shiftId: shiftId,
          shiftName: shiftName,
          amount: remainingToPayUSD,
          amountCents: Math.round(remainingToPayUSD * 100),
          ...(igtfAmountUSD > 0 ? { igtfAmount: igtfAmountUSD, totalWithIgtfUSD: totalDueWithIgtfUSD } : {}),
          ...(normCajaMethod === 'efectivo_bs' ? { amountBs: Number(totalBs.toFixed(2)) } : {}),
          method: cajaPaymentMethod,
          currency: isCopPayment ? 'COP' : cajaPaymentCurrency,
          ...(isCopPayment ? { amountCOP, copRateUsed: copRate } : {}),
          ...(recAccObj ? { receivedFinanceAccountId: recAccObj.id, receivedFinanceAccountName: recAccObj.name } : {}),
          ...(normCajaMethod === 'pago_movil' && cajaPagoMovilBank ? { senderBank: cajaPagoMovilBank } : {}),
          ...(normCajaMethod === 'pago_movil' && cajaPagoMovilPhone.trim() ? { senderPhone: cajaPagoMovilPhone.trim() } : {}),
          ...(cajaVuelto ? { ...cajaVuelto } : {}),
          reference: cajaPaymentRef.trim() || null,
          receiptImage: cajaReceiptImage || null,
          timestamp: new Date().toISOString(),
          approvedBy: reviewerName,
          clientName: payerName,
          clientId: finalClientId
        });

        if (cajaVuelto) {
          await recordCrossCurrencyVuelto({
            txId: cajaTxRef.id,
            sessionId: cajaPayingSession.id,
            paymentMethod: cajaPaymentMethod,
            totalUSD: totalDueWithIgtfUSD,
            vuelto: cajaVuelto,
            shiftId,
            registeredBy: reviewerName,
            tableOrClientLabel: targetLabelForVuelto,
            activeCurrency
          });
        }
      }

      const mixedSummary = isMixedSelected
        ? normalizedMixedLegs.filter(l => l.amountNum > 0).map(l => ({
            method: l.method,
            currency: l.currency,
            amountUSD: l.amountNum,
            reference: l.reference.trim() || null,
            igtfAmount: l.igtfAmount,
            ...(l.senderBank ? { senderBank: l.senderBank } : {}),
            ...(l.senderPhone ? { senderPhone: l.senderPhone.trim() } : {})
          }))
        : null;

      const effectiveMethodForSession = isFullAbonoCoverage ? 'saldo_favor' : cajaPaymentMethod;
      const effectiveRefForSession = isFullAbonoCoverage
        ? 'SALDO-FAVOR-CRM'
        : isMixedSelected
          ? (normalizedMixedLegs.map(l => l.reference.trim()).filter(Boolean).join(' / ') || 'MIXTO')
          : (cajaPaymentRef.trim() || 'N/A');

      // Update session to completed & validated
      const accounts = cajaPayingSession.accounts || [{ id: 'default', name: 'Cuenta 1' }];
      const paidAccounts = accounts.map((a: any) => ({ ...a, status: 'paid' }));

      await updateDoc(doc(db, 'sessions', cajaPayingSession.id), {
        status: 'completed',
        paymentStatus: 'validated',
        paymentMethod: effectiveMethodForSession,
        paymentReference: isMixedSelected ? effectiveRefForSession : (cajaPaymentRef.trim() || (isFullAbonoCoverage ? 'SALDO-FAVOR-CRM' : null)),
        customerName: payerName,
        clientId: finalClientId,
        accounts: paidAccounts,
        totalAmount: totalUSD,
        ...(mixedSummary ? { mixedPayments: mixedSummary } : {}),
        payment: {
          method: effectiveMethodForSession,
          reference: effectiveRefForSession,
          receiptImage: cajaReceiptImage || null,
          currency: isFullAbonoCoverage ? 'USD' : isMixedSelected ? 'MIX' : (isCopPayment ? 'COP' : cajaPaymentCurrency),
          ...(isCopPayment && !isFullAbonoCoverage && !isMixedSelected ? { amountCOP, copRateUsed: copRate } : {}),
          ...(recAccObj && !isFullAbonoCoverage && !isMixedSelected ? { receivedFinanceAccountId: recAccObj.id, receivedFinanceAccountName: recAccObj.name } : {}),
          ...(normCajaMethod === 'pago_movil' && !isMixedSelected && cajaPagoMovilBank ? { senderBank: cajaPagoMovilBank } : {}),
          ...(normCajaMethod === 'pago_movil' && !isMixedSelected && cajaPagoMovilPhone.trim() ? { senderPhone: cajaPagoMovilPhone.trim() } : {}),
          ...(mixedSummary ? { mixedPayments: mixedSummary } : {}),
          ...(cajaVuelto ? { ...cajaVuelto } : {}),
          ...(appliedAbonoUSD > 0 ? { abonoAppliedUSD: Number(appliedAbonoUSD.toFixed(2)), abonoClientName: payerName } : {}),
          ...(igtfAmountUSD > 0 ? { igtfUSD: igtfAmountUSD } : {}),
          totalUSD: totalUSD,
          totalBs: totalUSD * exchangeRate,
          tipUSD: cajaPayingBreakdown.serviceUSD,
          timestamp: new Date().toISOString(),
          approvedBy: reviewerName
        }
      });

      // If dine-in table: free table
      if (!isDelivery && cajaPayingSession.tableId) {
        const matchingTables = tables.filter(t => t.id === cajaPayingSession.tableId || String(t.number) === String(cajaPayingSession.tableNumber));
        for (const mt of matchingTables) {
          await updateDoc(doc(db, 'tables', mt.id), { status: 'free' }).catch(() => {});
        }
        await updateDoc(doc(db, 'tables', cajaPayingSession.tableId), { status: 'free' }).catch(() => {});
      }

      // Mark orders as delivered across ALL accounts (prevents stale KDS 'ready' banners in POS!)
      for (const acc of accounts) {
        const ordersRef = collection(db, 'sessions', cajaPayingSession.id, 'accounts', acc.id || 'default', 'orders');
        const orderSnaps = await getDocs(ordersRef).catch(() => ({ docs: [] } as any));
        if (orderSnaps.docs && orderSnaps.docs.length > 0) {
          const promises = orderSnaps.docs.map((orderDoc: any) => {
            return updateDoc(doc(db, 'sessions', cajaPayingSession.id, 'accounts', acc.id || 'default', 'orders', orderDoc.id), {
              status: 'delivered'
            }).catch(() => {});
          });
          await Promise.all(promises);
        }
      }

      // Log action in audit bitácora
      const targetLabel = isDelivery ? 'Delivery / Pick Up' : formatTableLabel(cajaPayingSession.tableNumber || cajaPayingSession.tableId);
      await logAction(
        'finance',
        reviewerName,
        `Cobro y Cierre en Caja (${targetLabel})`,
        `Turno: ${shiftName} - Cliente: ${payerName} - Total: ${formatPrice(totalDueWithIgtfUSD)} ${activeCurrency} (${effectiveMethodForSession.toUpperCase()})`
      );

      const completedPaidSession = {
        ...cajaPayingSession,
        status: 'completed',
        paymentStatus: 'validated',
        paymentMethod: effectiveMethodForSession,
        paymentReference: cajaPaymentRef.trim() || (isFullAbonoCoverage ? 'SALDO-FAVOR-CRM' : null),
        customerName: payerName,
        clientId: finalClientId,
        customerCedula: (cajaCrmMode === 'new' ? cajaNewClientCedula.trim() : selectedCrmObj?.cedula) || cajaPayingSession.customerCedula || '',
        accounts: paidAccounts,
        totalAmount: totalUSD,
        payment: {
          method: effectiveMethodForSession,
          reference: effectiveRefForSession,
          currency: isFullAbonoCoverage ? 'USD' : (isCopPayment ? 'COP' : cajaPaymentCurrency),
          ...(isCopPayment && !isFullAbonoCoverage ? { amountCOP, copRateUsed: copRate } : {}),
          ...(recAccObj && !isFullAbonoCoverage ? { receivedFinanceAccountId: recAccObj.id, receivedFinanceAccountName: recAccObj.name } : {}),
          ...(cajaVuelto ? { ...cajaVuelto } : {}),
          ...(appliedAbonoUSD > 0 ? { abonoAppliedUSD: Number(appliedAbonoUSD.toFixed(2)), abonoClientName: payerName } : {}),
          ...(igtfAmountUSD > 0 ? { igtfUSD: igtfAmountUSD } : {}),
          totalUSD: totalUSD,
          totalBs: totalUSD * exchangeRate,
          tipUSD: cajaPayingBreakdown.serviceUSD,
          timestamp: new Date().toISOString(),
          approvedBy: reviewerName
        }
      };

      playCashSound();
      showToast(`✅ Pago de ${formatPrice(totalDueWithIgtfUSD)} procesado y ${isDelivery ? 'pedido entregado' : 'mesa liberada'}.`);
      setCajaPayingSession(null);
      if (viewingDeliveryOrder?.id === cajaPayingSession.id) {
        setViewingDeliveryOrder(null);
      }
      // Show printable customer receipt ticket immediately after payment
      openReceiptTicketForSession(completedPaidSession);
    } catch (err) {
      console.error('Error confirming payment in Caja:', err);
      playErrorSound();
      showToast('❌ Error al procesar el pago.');
    } finally {
      setIsSubmittingCajaPayment(false);
    }
  };

  const handlePrintDeliveryKitchenTicket = async (sessionToPrint: any) => {
    try {
      const ordersRef = collection(db, 'sessions', sessionToPrint.id, 'accounts', 'default', 'orders');
      const snap = await getDocs(ordersRef).catch(() => ({ docs: [] } as any));
      const itemsList = snap.docs.map((d: any) => {
        const od = d.data();
        return {
          itemName: od.itemName || od.name || 'Producto',
          variantName: od.variantName || undefined,
          quantity: od.quantity || 1,
          price: od.price || 0,
          note: od.note || od.notes || '',
          extras: od.extras || [],
          customOptions: Array.isArray(od.customOptions)
            ? od.customOptions.map((co: any) => ({ groupName: co.groupName, name: co.name }))
            : undefined
        };
      });

      printKitchenTicket({
        tableName: `DELIVERY/LLEVAR: ${sessionToPrint.customerName || 'Cliente'}`,
        waiterName: currentUser?.name || localStorage.getItem('demo_user_name') || 'Caja',
        timestamp: new Date().toISOString(),
        items: itemsList,
        paperWidth: (settings as any)?.kitchenPaperWidth || '80mm',
        restaurantName: (settings as any)?.restaurantName || 'BISTROFLOW'
      });
      showToast('🖨️ Ticket de cocina enviado a impresión.');
    } catch (err) {
      console.error('Error printing kitchen ticket:', err);
      showToast('❌ Error al imprimir ticket.');
    }
  };

  return (
    <div className="relative w-full flex-1 flex flex-col space-y-5 pb-16 min-h-full">
      {/* FIXED FLOATING TOAST FEEDBACK */}
      {toastMessage && (
        <div className="fixed top-5 right-5 z-[130] max-w-sm">
          <div className="bg-slate-900 text-white px-4 py-3 rounded-2xl flex items-center justify-between gap-3 border border-slate-700 shadow-2xl text-xs sm:text-sm font-semibold">
            <span>{toastMessage}</span>
            <button
              type="button"
              onClick={() => setToastMessage(null)}
              className="p-0.5 rounded hover:bg-white/10 cursor-pointer shrink-0"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {!(
        viewingReceiptImage ||
        viewingCompletedSession ||
        viewingTicketData ||
        isLoadingTicket ||
        confirmingSession ||
        viewingDeliveryOrder ||
        cajaPayingSession ||
        isOpeningShiftModalOpen ||
        isCashMovementModalOpen ||
        (isClosingShiftModalOpen && activeShift) ||
        viewingShiftDetails ||
        transferSession
      ) && (
        <>
      <ERPPageHeader
        icon={<Receipt size={20} />}
        title="Caja y Tesorería"
        subtitle={`Turnos de caja, validación de pagos y cobros · Cajero: ${currentUser?.name || localStorage.getItem('demo_user_name') || 'Caja'}`}
        actions={
          onViewChange ? (
            <button
              onClick={() => onViewChange('waiter')}
              className="btn-brand px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer"
            >
              <ShoppingBag size={15} />
              <span>Terminal POS / Venta</span>
            </button>
          ) : undefined
        }
      />

      {/* SHIFT STATUS BANNER */}
      <div className="mb-6">
        {activeShift ? (
          <div className="bg-gradient-to-r from-slate-900 via-slate-900 to-slate-800 text-white p-5 sm:p-6 rounded-2xl shadow-sm border border-slate-800 relative overflow-hidden">
            <div className="absolute right-0 top-0 bottom-0 opacity-10 pointer-events-none flex items-center pr-8">
              <ShieldCheck size={150} />
            </div>
            <div className="relative z-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-5">
              <div className="space-y-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-1 rounded-lg flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 bg-emerald-400 rounded-full" />
                    Turno Activo: {activeShift.shiftName}
                  </span>
                  <span className="text-xs text-slate-300 font-semibold bg-white/10 px-2.5 py-1 rounded-lg">
                    Cajero: {activeShift.openedBy}
                  </span>
                  <span className="text-xs text-slate-400 font-medium">
                    Inició: {new Date(activeShift.openedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
                <div className="flex items-baseline gap-4 pt-1 flex-wrap">
                  <div>
                    <span className="text-[10px] text-slate-400 uppercase font-bold block">Fondo Inicial ({currencySymbol} / Bs)</span>
                    <span className="text-xl font-black text-white">
                      {formatPrice(Number(activeShift.initialCashUSD) || 0)}
                      <span className="text-xs text-emerald-400 font-bold ml-1.5">
                        (Bs. {(Number(activeShift.initialCashBs) || 0).toFixed(2)})
                      </span>
                    </span>
                  </div>
                  <div className="border-l border-white/10 pl-4">
                    <span className="text-[10px] text-slate-400 uppercase font-bold block">Efectivo Esperado en Caja</span>
                    <span className="text-xl font-black text-emerald-400">
                      {formatPrice(expectedShiftCashUSD)}
                      <span className="text-xs text-slate-300 font-bold ml-1.5">
                        (Bs. {expectedShiftCashBs.toFixed(2)})
                      </span>
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2.5 w-full md:w-auto shrink-0">
                <button
                  onClick={() => setIsCashMovementModalOpen(true)}
                  className="flex-1 md:flex-none px-4 py-3 bg-white/10 hover:bg-white/20 text-white rounded-2xl font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 border border-white/10 transition-all cursor-pointer"
                >
                  <PlusCircle size={15} className="text-emerald-400" />
                  <span>Entrada / Salida</span>
                </button>
                <button
                  onClick={() => {
                    setClosingCountedCashUSD(expectedShiftCashUSD > 0 ? expectedShiftCashUSD.toFixed(2) : '0.00');
                    setClosingCountedCashBs(expectedShiftCashBs > 0 ? expectedShiftCashBs.toFixed(2) : '0.00');
                    setClosingCountedCashCOP(expectedShiftCashCOP > 0 ? String(Math.round(expectedShiftCashCOP)) : '0');
                    setClosingCountedTarjetaBs('');
                    setIsClosingShiftModalOpen(true);
                  }}
                  className="flex-1 md:flex-none px-5 py-3 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black rounded-2xl text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 transition-all cursor-pointer"
                >
                  <Lock size={15} />
                  <span>Cierre & Arqueo Z</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-slate-900/5 border border-amber-300/60 p-6 rounded-[28px] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-sm">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 bg-amber-500 text-white rounded-2xl flex items-center justify-center shrink-0 shadow-md">
                <Unlock size={24} />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-black uppercase tracking-wider text-amber-700 bg-amber-100 px-2.5 py-0.5 rounded-full">
                    Caja Cerrada
                  </span>
                  <span className="text-xs text-slate-500 font-bold">Sin turno activo</span>
                </div>
                <h3 className="text-lg font-black text-slate-900 mt-1">Apertura de Turno Requerida</h3>
                <p className="text-xs text-slate-500">
                  Abre el turno de caja para registrar el fondo inicial de efectivo y consolidar las ventas del turno.
                </p>
              </div>
            </div>
            <button
              onClick={() => setIsOpeningShiftModalOpen(true)}
              className="w-full sm:w-auto px-6 py-3.5 bg-slate-900 hover:bg-black text-white font-black rounded-2xl text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-xl shrink-0 transition-all cursor-pointer"
            >
              <Key size={16} className="text-amber-400" />
              <span>Abrir Turno de Caja</span>
            </button>
          </div>
        )}
      </div>

      {/* METRIC CARDS - 2 per line on mobile for high density and visibility */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4 mb-5 sm:mb-8">
        {/* 1. Total Conciliado Hoy / Turno */}
        <div
          onClick={() => setActiveTab('daily_accounts')}
          className="bg-white p-3.5 sm:p-5 rounded-2xl sm:rounded-3xl border border-slate-200/80 shadow-xs flex flex-col justify-between cursor-pointer hover:border-emerald-300 transition-all"
        >
          <div>
            <div className="flex items-center justify-between mb-1 gap-1">
              <span className="text-[9px] sm:text-[10px] uppercase tracking-wider text-slate-400 font-extrabold block truncate">
                Total Conciliado
              </span>
              <span className="text-[8px] sm:text-[9px] font-black bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded shrink-0">
                {validatedSessions.length} {validatedSessions.length === 1 ? 'cta' : 'ctas'}
              </span>
            </div>
            <div className="text-lg sm:text-2xl lg:text-3xl font-black text-slate-900 tracking-tight truncate">
              {formatPrice(totalReconciled)}
            </div>
          </div>
          <div className="text-[10px] sm:text-xs text-slate-500 font-medium mt-2 pt-1.5 border-t border-slate-100 flex items-center justify-between">
            <span className="truncate">Ver cuentas y tickets</span>
            <span className="text-emerald-600 font-bold shrink-0 ml-1">Ver →</span>
          </div>
        </div>

        {/* 2. Por Validar (Digitales) */}
        <div 
          onClick={() => setActiveTab('validation')}
          className="bg-white p-3.5 sm:p-5 rounded-2xl sm:rounded-3xl border border-slate-200/80 shadow-xs flex flex-col justify-between cursor-pointer hover:border-indigo-300 transition-all"
        >
          <div>
            <div className="flex items-center justify-between mb-1 gap-1">
              <span className="text-[9px] sm:text-[10px] uppercase tracking-wider text-slate-400 font-extrabold block truncate">
                Por Validar
              </span>
              {pendingSessions.length > 0 && (
                <span className="w-2 h-2 bg-indigo-500 rounded-full animate-ping shrink-0" />
              )}
            </div>
            <div className="text-lg sm:text-2xl lg:text-3xl font-black text-indigo-600 tracking-tight flex items-baseline gap-1.5 truncate">
              {pendingSessions.length}
              <span className="text-[10px] sm:text-xs text-slate-400 font-bold truncate">trans.</span>
            </div>
          </div>
          <p className="text-[10px] sm:text-xs text-slate-500 mt-2 pt-1.5 border-t border-slate-100 font-medium truncate">
            {pendingSessions.length > 0 ? 'Pago Móvil / Zelle / Punto' : 'Sin pendientes'}
          </p>
        </div>

        {/* 3. Por Cobrar (Sala / Delivery) */}
        <div 
          onClick={() => setActiveTab('tables')}
          className="bg-white p-3.5 sm:p-5 rounded-2xl sm:rounded-3xl border border-slate-200/80 shadow-xs flex flex-col justify-between cursor-pointer hover:border-amber-300 transition-all"
        >
          <div>
            <div className="flex items-center justify-between mb-1 gap-1">
              <span className="text-[9px] sm:text-[10px] uppercase tracking-wider text-slate-400 font-extrabold block truncate">
                Por Cobrar
              </span>
              <span className="text-[8px] sm:text-[9px] font-black bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded shrink-0">
                {dineInSessions.length + deliveryPickupSessions.length} ctas
              </span>
            </div>
            <div className="text-lg sm:text-2xl lg:text-3xl font-black text-slate-900 tracking-tight truncate">
              {formatPrice(totalOpenBalanceUSD)}
            </div>
          </div>
          <div className="text-[10px] sm:text-xs text-slate-500 font-medium mt-2 pt-1.5 border-t border-slate-100 flex items-center justify-between">
            <span className="truncate">Mesas & Delivery</span>
            <span className="text-amber-600 font-bold shrink-0 ml-1">En consumo</span>
          </div>
        </div>

        {/* 4. Efectivo en Gaveta / Caja */}
        <div 
          onClick={() => setActiveTab('shifts')}
          className="bg-white p-3.5 sm:p-5 rounded-2xl sm:rounded-3xl border border-slate-200/80 shadow-xs flex flex-col justify-between cursor-pointer hover:border-emerald-300 transition-all"
        >
          <div>
            <div className="flex items-center justify-between mb-1 gap-1">
              <span className="text-[9px] sm:text-[10px] uppercase tracking-wider text-slate-400 font-extrabold block truncate">
                Efectivo en Caja ({activeCurrency})
              </span>
              <span className={`text-[8px] sm:text-[9px] font-black px-1.5 py-0.5 rounded shrink-0 ${
                isShiftsLoading ? 'bg-slate-100 text-slate-500' : activeShift ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'
              }`}>
                {isShiftsLoading ? '...' : activeShift ? 'Turno' : 'Cerrada'}
              </span>
            </div>
            <div className="text-lg sm:text-2xl lg:text-3xl font-black text-emerald-600 tracking-tight truncate">
              {formatPrice(expectedShiftCashUSD)}
            </div>
          </div>
          <div className="text-[10px] sm:text-xs text-slate-500 font-medium mt-2 pt-1.5 border-t border-slate-100 flex items-center justify-between">
            <span className="truncate">{formatBs(expectedShiftCashBs)}</span>
            <span className="text-slate-400 font-medium shrink-0 ml-1">Gaveta</span>
          </div>
        </div>
      </div>

      {/* Mandatory Cash Shift Opening Banner (deferred until shifts finish loading) */}
      {isShiftsLoading ? (
        <div className="mb-4 bg-white border border-slate-200/80 rounded-2xl p-4 flex items-center gap-3 shadow-2xs">
          <div className="w-5 h-5 border-2 border-slate-300 border-t-slate-800 rounded-full animate-spin shrink-0" />
          <span className="text-xs font-bold text-slate-500">Verificando estado del turno de caja...</span>
        </div>
      ) : !activeShift && (
        <div className="mb-8 bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-rose-500/10 border-2 border-amber-500/30 rounded-[28px] p-5 sm:p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-xs">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-md shadow-amber-500/20">
              <Lock size={22} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h4 className="text-base font-black text-slate-950">CAJA CERRADA — Apertura de Turno Requerida</h4>
                <span className="text-[10px] font-black bg-rose-100 text-rose-700 px-2.5 py-0.5 rounded-full uppercase tracking-wider">Facturación Bloqueada</span>
              </div>
              <p className="text-xs text-slate-600 mt-1 max-w-2xl leading-relaxed">
                Por normativa de arqueo y trazabilidad contable, es <strong>obligatorio aperturar un turno de caja</strong> antes de tomar comandas, validar pagos o cerrar cuentas.
              </p>
            </div>
          </div>
          <button
            onClick={() => setIsOpeningShiftModalOpen(true)}
            className="shrink-0 btn-brand px-5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer"
          >
            <Key size={15} />
            <span>Abrir Turno de Caja Ahora</span>
          </button>
        </div>
      )}

      {/* Navigation tabs - Unified White ERPSubMenuTabs Bar */}
      <ERPSubMenuTabs
        className="mb-5"
        activeId={activeTab}
        onChange={(id) => setActiveTab(id as any)}
        tabs={[
          { id: 'validation', label: 'Validación de Pagos', icon: <ShieldCheck size={14} />, badge: pendingSessions.length },
          { id: 'tables', label: 'Mesas & Cuentas de Sala', icon: <Receipt size={14} />, badge: dineInSessions.length },
          { id: 'delivery_pickup', label: 'Delivery & Pickup', icon: <ShoppingBag size={14} />, badge: deliveryPickupSessions.length },
          { id: 'daily_accounts', label: 'Cuentas del Día', icon: <FileText size={14} />, badge: todayInvoicedAccounts.length },
          { id: 'credits', label: 'Aprobación de Créditos (CxC)', icon: <CreditCard size={14} />, badge: creditSessions.length },
          { id: 'shifts', label: 'Turnos & Arqueo Z', icon: <Lock size={14} />, badge: isShiftsLoading ? '...' : activeShift ? 'Abierto' : 'Cerrado' }
        ]}
      />

      {/* TAB RENDERS */}
      <div className={`grid grid-cols-1 ${activeTab === 'daily_accounts' ? '' : 'lg:grid-cols-3'} gap-10`}>
        
        {/* Left column / core list depending on tab */}
        <div className={`${activeTab === 'daily_accounts' ? 'w-full' : 'lg:col-span-2'} space-y-6`}>
          
          {activeTab === 'shifts' && (
            <div className="space-y-8">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="font-bold text-lg flex items-center gap-2">
                  <Receipt className="text-amber-600" size={20} />
                  <span>Gestión de Turnos y Arqueos Z</span>
                </h3>
                {!activeShift ? (
                  <button
                    onClick={() => setIsOpeningShiftModalOpen(true)}
                    className="bg-black hover:bg-slate-800 text-white px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-md transition-all"
                  >
                    <Key size={14} className="text-amber-400" />
                    <span>Abrir Nuevo Turno</span>
                  </button>
                ) : (
                  <div className="flex gap-2">
                    <button
                      onClick={() => setIsCashMovementModalOpen(true)}
                      className="bg-slate-100 hover:bg-slate-200 text-slate-800 px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors border border-slate-200"
                    >
                      <PlusCircle size={14} className="text-emerald-600" />
                      <span>Movimiento Efectivo</span>
                    </button>
                    <button
                      onClick={() => {
                        setClosingCountedCashUSD(expectedShiftCashUSD > 0 ? expectedShiftCashUSD.toFixed(2) : '0.00');
                        setClosingCountedCashBs(expectedShiftCashBs > 0 ? expectedShiftCashBs.toFixed(2) : '0.00');
                        setClosingCountedCashCOP(expectedShiftCashCOP > 0 ? String(Math.round(expectedShiftCashCOP)) : '0');
                        setClosingCountedTarjetaBs('');
                        setIsClosingShiftModalOpen(true);
                      }}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-md transition-all"
                    >
                      <Lock size={14} />
                      <span>Cierre Z</span>
                    </button>
                  </div>
                )}
              </div>

              {/* ACTIVE SHIFT LIVE CARD */}
              {activeShift ? (
                <div className="bg-white rounded-[32px] p-6 border border-slate-100 shadow-sm space-y-6">
                  <div className="flex items-center justify-between flex-wrap gap-3 pb-4 border-b border-slate-100">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 bg-emerald-500 rounded-full animate-ping" />
                        <span className="font-black text-lg text-slate-900">{activeShift.shiftName}</span>
                        <span className="text-xs bg-emerald-50 text-emerald-700 font-extrabold px-2.5 py-0.5 rounded-full uppercase tracking-wider">
                          Turno en Curso
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 mt-1">
                        Apertura: {new Date(activeShift.openedAt).toLocaleString()} • Responsable: <strong className="text-slate-700">{activeShift.openedBy}</strong>
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="text-[10px] text-slate-400 font-bold uppercase block">Fondo Inicial</span>
                      <span className="text-sm font-black text-slate-900">{formatPrice(Number(activeShift.initialCashUSD) || 0)} {activeCurrency}</span>
                      <span className="text-xs text-rose-600 font-bold block">Bs. {(Number(activeShift.initialCashBs) || 0).toFixed(2)}</span>
                    </div>
                  </div>

                  {/* Breakdown grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100">
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">💵 Efectivo {activeCurrency} / Bs</span>
                      <span className="text-base font-black text-slate-900">{formatPrice(shiftCashUSD)}</span>
                      <span className="text-[10px] font-bold text-rose-600 block">Bs. {shiftCashBs.toFixed(2)}</span>
                    </div>
                    <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100">
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">📱 Pago Móvil</span>
                      <span className="text-base font-black text-slate-900">{formatPrice(shiftPagoMovilUSD)}</span>
                      <span className="text-[10px] font-bold text-slate-500 block">Bs. {(shiftPagoMovilUSD * exchangeRate).toFixed(2)}</span>
                      {shiftVueltoPagoMovilUSD > 0 && (
                        <span className="text-[10px] font-bold text-rose-600 block mt-0.5">
                          Vueltos PM: -{formatBs(shiftVueltoPagoMovilBs)}
                        </span>
                      )}
                    </div>
                    <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100">
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">📧 Zelle</span>
                      <span className="text-base font-black text-slate-900">{formatPrice(shiftZelleUSD)}</span>
                    </div>
                    <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100">
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">💳 Punto de Venta</span>
                      <span className="text-base font-black text-slate-900">{formatPrice(shiftTarjetaUSD)}</span>
                      <span className="text-[10px] font-bold text-slate-500 block">Bs. {(shiftTarjetaUSD * exchangeRate).toFixed(2)}</span>
                    </div>
                    <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100">
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">📜 Créditos por Cobrar</span>
                      <span className="text-base font-black text-amber-700">{formatPrice(shiftCreditoUSD)}</span>
                    </div>
                    {(isCopEnabledInSettings || shiftCopUSD > 0) && (
                      <div className="bg-amber-50/70 p-4 rounded-2xl border border-amber-200/70">
                        <span className="text-[10px] font-bold text-amber-800 uppercase block">🇨🇴 Pesos (COP)</span>
                        <span className="text-base font-black text-amber-950 font-mono">{formatCOP(shiftCopAmount)}</span>
                        <span className="text-[10px] font-bold text-amber-700 block">≈ {formatPrice(shiftCopUSD)}</span>
                      </div>
                    )}
                    <div className="bg-emerald-50 p-4 rounded-2xl border border-emerald-100">
                      <span className="text-[10px] font-bold text-emerald-800 uppercase block">📦 Pedidos Cobrados</span>
                      <span className="text-base font-black text-emerald-900">{shiftCompletedSessions.length} pedidos</span>
                    </div>
                  </div>

                  {/* Cash movements section */}
                  <div className="pt-2 border-t border-slate-100">
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                        <Calculator size={14} className="text-slate-400" />
                        <span>Movimientos de Caja Chica ({shiftCashMovements.length})</span>
                      </span>
                      <button
                        onClick={() => setIsCashMovementModalOpen(true)}
                        className="text-[11px] font-bold text-indigo-600 hover:underline flex items-center gap-1"
                      >
                        <PlusCircle size={12} />
                        <span>Registrar Retiro / Ingreso</span>
                      </button>
                    </div>

                    {shiftCashMovements.length === 0 ? (
                      <p className="text-xs text-slate-400 italic bg-slate-50 p-3 rounded-xl border border-slate-100 text-center">
                        No se han registrado entradas ni salidas de efectivo en este turno.
                      </p>
                    ) : (
                      <div className="space-y-2 max-h-40 overflow-y-auto scrollbar-thin pr-1">
                        {shiftCashMovements.map((m: any, idx: number) => (
                          <div key={m.id || idx} className="flex items-center justify-between bg-slate-50 p-2.5 rounded-xl border border-slate-100 text-xs">
                            <div className="flex items-center gap-2">
                              <span className={`w-2 h-2 rounded-full ${m.type === 'in' ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                              <span className="font-bold text-slate-800">{m.reason}</span>
                              <span className="text-[10px] text-slate-400 font-mono">
                                ({new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})
                              </span>
                            </div>
                            <div className="font-bold font-mono text-right shrink-0">
                              {m.paymentMethod === 'pesos_cop' && m.amountCOP > 0 ? (
                                <>
                                  <span>{m.type === 'in' ? '+' : '-'}{formatCOP(Number(m.amountCOP))}</span>
                                  <span className="text-[10px] text-slate-400 ml-1">({formatPrice(Number(m.amountUSD || 0))})</span>
                                </>
                              ) : m.isVueltoAdjustment && (m.paymentMethod === 'efectivo_bs' || m.paymentMethod === 'pago_movil_vuelto') ? (
                                <>
                                  <span>{m.type === 'in' ? '+' : '-'}{formatBs(Number(m.amountBs || 0))}</span>
                                  <span className="text-[10px] text-slate-400 ml-1">({formatPrice(Number(m.amountUSD || 0))})</span>
                                </>
                              ) : (
                                <>
                                  <span>{m.type === 'in' ? '+' : '-'}{formatPrice(Number(m.amountUSD || 0))} {activeCurrency}</span>
                                  {m.amountBs > 0 && <span className="text-[10px] text-slate-400 ml-1">(Bs. {m.amountBs})</span>}
                                </>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="bg-slate-50 rounded-[32px] p-8 text-center border border-dashed border-slate-200">
                  <Unlock size={36} className="mx-auto text-amber-500 mb-3" />
                  <h4 className="font-black text-slate-800 text-base">Caja Cerrada</h4>
                  <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                    No hay ningún turno abierto en este momento. Presiona "Abrir Nuevo Turno" para iniciar operaciones.
                  </p>
                </div>
              )}

              {/* CLOSED SHIFTS HISTORY */}
              <div className="space-y-4 pt-4">
                <h4 className="font-black text-slate-900 text-sm flex items-center justify-between border-b border-slate-100 pb-2">
                  <span className="flex items-center gap-2">
                    <Archive size={16} className="text-slate-400" />
                    Histórico de Cierres de Turno (Reportes Z)
                  </span>
                  <span className="text-xs font-bold text-slate-400">{shiftsList.filter(s => s.status === 'closed').length} cierres</span>
                </h4>

                {shiftsList.filter(s => s.status === 'closed').length === 0 ? (
                  <div className="text-center py-8 text-xs text-slate-400 italic bg-white rounded-2xl border border-slate-100 p-6">
                    Aún no hay cierres de turno registrados.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {shiftsList.filter(s => s.status === 'closed').map((s: any) => {
                      const diffUSD = Number(s.differenceUSD) || 0;
                      const isExact = Math.abs(diffUSD) < 0.01;
                      const isSurplus = diffUSD > 0.01;
                      return (
                        <div key={s.id} className="bg-white rounded-2xl p-5 border border-slate-100 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 hover:border-slate-200 transition-all">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-black text-slate-900 text-sm">{s.shiftName}</span>
                              <span className="text-[10px] bg-slate-100 text-slate-600 font-bold px-2 py-0.5 rounded-full">
                                Cajero: {s.closedBy || s.openedBy}
                              </span>
                              <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full uppercase tracking-wider ${
                                isExact ? 'bg-emerald-50 text-emerald-700' : isSurplus ? 'bg-blue-50 text-blue-700' : 'bg-rose-50 text-rose-700'
                              }`}>
                                {isExact ? '✨ Cuadrado' : isSurplus ? `🟢 Sobrante +${formatPrice(diffUSD)}` : `🔴 Faltante -${formatPrice(Math.abs(diffUSD))}`}
                              </span>
                            </div>
                            <p className="text-xs text-slate-400 font-medium">
                              {new Date(s.openedAt).toLocaleDateString()} ({new Date(s.openedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} - {new Date(s.closedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})
                            </p>
                          </div>

                          <div className="flex items-center gap-4 w-full sm:w-auto justify-between sm:justify-end border-t sm:border-t-0 pt-3 sm:pt-0 border-slate-100">
                            <div className="text-right">
                              <span className="text-[10px] text-slate-400 uppercase font-bold block">Consolidado Total</span>
                              <span className="text-sm font-black text-slate-900">{formatPrice(s.salesSummary?.totalCollectedUSD || 0)}</span>
                            </div>
                            <button
                              onClick={() => setViewingShiftDetails(s)}
                              className="px-3.5 py-2 bg-slate-100 hover:bg-black hover:text-white text-slate-800 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shrink-0"
                            >
                              <Eye size={14} />
                              <span>Ver Reporte Z</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
          
          {activeTab === 'validation' && (
            <>
              <h3 className="font-bold text-lg flex items-center gap-2 border-b border-slate-100 pb-3">
                <span>Transacciones por Verificar</span>
                <span className="text-xs font-bold bg-indigo-50 text-indigo-600 px-2.5 py-0.5 rounded-full">
                  {pendingSessions.length} pendientes
                </span>
              </h3>

              {isLoading ? (
                <div className="flex justify-center py-20">
                  <div className="w-10 h-10 border-4 border-black border-t-transparent rounded-full animate-spin" />
                </div>
              ) : pendingSessions.length === 0 ? (
                <div className="bg-white rounded-[32px] p-12 text-center border border-slate-100 shadow-sm">
                  <CheckCircle2 size={48} className="mx-auto text-emerald-500 mb-4" />
                  <p className="font-bold text-lg text-slate-800">Caja Cuadrada & Al Día</p>
                  <p className="text-slate-400 text-sm mt-1">No hay pagos pendientes de validación digital en este momento.</p>
                </div>
              ) : (
                <div className="space-y-6">
                  <AnimatePresence>
                    {pendingSessions.map(session => (
                      <PendingPaymentCard 
                        key={session.id} 
                        session={session} 
                        exchangeRate={exchangeRate}
                        isProcessing={isProcessing && processingSessionId === session.id}
                        onShowReceipt={(src) => setViewingReceiptImage(src)}
                        onApprove={() => executeApprovePayment(session)}
                        onReject={() => {
                          setConfirmingSession({ session, type: 'reject' });
                          setRejectionReasonInput('');
                        }}
                      />
                    ))}
                  </AnimatePresence>
                </div>
              )}
            </>
          )}

          {activeTab === 'tables' && (
            <>
              <h3 className="font-bold text-lg flex items-center gap-2 border-b border-slate-100 pb-3">
                <span>Distribución de Mesas Activas</span>
                <span className="text-xs font-bold bg-slate-100 text-slate-700 px-2.5 py-0.5 rounded-full">
                  {dineInSessions.length} mesas abiertas
                </span>
              </h3>

              {dineInSessions.length === 0 ? (
                <div className="bg-white rounded-[32px] p-12 text-center border border-slate-100 shadow-sm">
                  <Inbox size={48} className="mx-auto text-slate-300 mb-4" />
                  <p className="font-bold text-lg text-slate-800">Sala Vacía</p>
                  <p className="text-slate-400 text-sm mt-1">No hay mesas o cuentas activas en la sala actualmente.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {dineInSessions.map(session => (
                    <CajaTableSessionCard 
                      key={session.id} 
                      session={session} 
                      tables={tables} 
                      exchangeRate={exchangeRate}
                      serviceChargeEnabled={isDineInServiceEnabled}
                      serviceChargePercent={serviceChargePercent}
                      onViewDelivery={(s) => setViewingDeliveryOrder(s)}
                      onViewPreBill={(s) => openPreBillForSession(s)}
                      onOpenTransfer={(s) => {
                        setTransferSession(s);
                        setTargetTableId('');
                        setTransferActionType('move');
                      }}
                      onPayAndCloseSession={(s) => handleStartCajaPayment(s)}
                      onCancelSession={(s) => setCancellingSessionModal({ session: s, reason: '', isSubmitting: false })}
                    />
                  ))}
                </div>
              )}
            </>
          )}

          {activeTab === 'delivery_pickup' && (
            <div className="space-y-6">
              <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2 shrink-0">
                  <ShoppingBag className="text-amber-600" size={20} />
                  <h3 className="font-bold text-lg text-slate-900">Pedidos de Delivery & Pick Up</h3>
                  <span className="text-xs font-bold bg-amber-50 text-amber-800 px-2.5 py-0.5 rounded-full border border-amber-200/60">
                    {deliveryPickupSessions.length} activos
                  </span>
                </div>

                {/* Sub-filter chips (wrap cleanly so Entregados Hoy never clips) */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { id: 'all', label: 'Todos', count: deliveryPickupSessions.length + completedDeliveriesToday.length },
                    { id: 'ready', label: 'Validados / En Cocina', count: deliveryPickupSessions.filter(s => s.paymentStatus === 'validated').length },
                    { id: 'pending', label: 'Por Validar', count: deliveryPickupSessions.filter(s => s.paymentStatus === 'pending_validation').length },
                    { id: 'completed', label: 'Entregados Hoy', count: completedDeliveriesToday.length }
                  ].map(f => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setDeliveryFilter(f.id as any)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shrink-0 ${
                        deliveryFilter === f.id
                          ? 'bg-black text-white shadow-xs'
                          : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200/80'
                      }`}
                    >
                      <span>{f.label}</span>
                      <span className={`text-[10px] font-black px-1.5 py-0.2 rounded-full ${
                        deliveryFilter === f.id ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                      }`}>
                        {f.count}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Direct Access to Delivery Dispatch Tower */}
              {onViewChange && (
                <div className="bg-gradient-to-r from-amber-500 via-amber-600 to-amber-700 p-4 rounded-2xl shadow-sm text-slate-950 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-2">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-slate-950/10 flex items-center justify-center shrink-0">
                      <Truck size={22} className="text-slate-950" />
                    </div>
                    <div>
                      <h4 className="font-black text-sm text-slate-950">Torre de Control & Despacho Delivery</h4>
                      <p className="text-xs text-slate-900/80 font-medium">Asigna pedidos a motorizados, envía alertas por WhatsApp con link GPS y arquea el efectivo en mano.</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onViewChange('delivery_dispatch')}
                    className="w-full sm:w-auto bg-slate-950 hover:bg-slate-900 text-amber-400 font-black text-xs px-4 py-2.5 rounded-xl shadow transition-transform active:scale-95 flex items-center justify-center gap-2 cursor-pointer shrink-0"
                  >
                    <span>Abrir Torre de Despacho</span>
                    <ExternalLink size={13} />
                  </button>
                </div>
              )}

              {/* Delivery Orders List */}
              {(() => {
                let displayed = deliveryPickupSessions;
                if (deliveryFilter === 'ready') {
                  displayed = deliveryPickupSessions.filter(s => s.paymentStatus === 'validated');
                } else if (deliveryFilter === 'pending') {
                  displayed = deliveryPickupSessions.filter(s => s.paymentStatus === 'pending_validation');
                } else if (deliveryFilter === 'completed') {
                  displayed = completedDeliveriesToday;
                } else {
                  displayed = [...deliveryPickupSessions, ...completedDeliveriesToday];
                }

                if (displayed.length === 0) {
                  return (
                    <div className="bg-white rounded-[32px] p-12 text-center border border-slate-100 shadow-sm space-y-3">
                      <ShoppingBag size={48} className="mx-auto text-amber-500/60" />
                      <div>
                        <p className="font-bold text-lg text-slate-800">No hay pedidos en esta sección</p>
                        <p className="text-slate-400 text-xs mt-1">
                          Los pedidos generados desde el menú digital de clientes o desde el POS aparecerán aquí en tiempo real.
                        </p>
                      </div>
                    </div>
                  );
                }

                return (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {displayed.map(session => {
                      const isPickup = session.deliveryType === 'pickup' || session.type === 'pickup' || session.tableId === 'pickup';
                      const isCompleted = session.status === 'completed';
                      const isValidated = session.paymentStatus === 'validated' || (isCompleted && session.payment);
                      const isPending = session.paymentStatus === 'pending_validation';
                      
                      const totalUSD = session.totalAmount || session.payment?.totalUSD || session.pendingPayment?.totalUSD || 0;
                      const totalBs = totalUSD * exchangeRate;
                      const orderNum = session.orderNumber || session.id.slice(-4).toUpperCase();
                      const paymentMethodStr = session.payment?.method || session.pendingPayment?.method || session.paymentMethod || 'por_cobrar';
                      const paymentRefStr = session.payment?.reference || session.pendingPayment?.reference || session.paymentReference || '';
                      const isPorCobrar = !isValidated && !isPending && (
                        String(paymentMethodStr).toLowerCase() === 'por_cobrar' ||
                        !session.paymentStatus ||
                        session.paymentStatus === 'unpaid' ||
                        session.paymentStatus === 'pending'
                      );

                      return (
                        <div
                          key={session.id}
                          className={`bg-white rounded-2xl p-5 border shadow-sm transition-all flex flex-col justify-between gap-4 relative overflow-hidden ${
                            isPending 
                              ? 'border-amber-300 ring-2 ring-amber-100' 
                              : isPorCobrar
                                ? 'border-amber-200'
                                : isValidated && !isCompleted
                                  ? 'border-emerald-200'
                                  : 'border-slate-100 opacity-90'
                          }`}
                        >
                          {/* Top indicator stripe */}
                          <div className={`absolute top-0 left-0 right-0 h-1.5 ${
                            isPending || isPorCobrar ? 'bg-amber-500' : isCompleted ? 'bg-slate-300' : 'bg-emerald-500'
                          }`} />

                          <div className="space-y-3">
                            {/* Card Header: Type Badge, ID, Time, Status */}
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <div className="flex items-center gap-1.5">
                                <span className={`text-[10px] font-black px-2.5 py-1 rounded-full uppercase tracking-wider flex items-center gap-1 ${
                                  isPickup ? 'bg-purple-50 text-purple-700 border border-purple-200' : 'bg-amber-50 text-amber-800 border border-amber-200'
                                }`}>
                                  {isPickup ? '🛍️ Retiro en Local' : '🛵 Delivery Express'}
                                </span>
                                <span className="font-mono font-bold text-xs text-slate-700">
                                  #{orderNum}
                                </span>
                              </div>

                              <div>
                                {isPending ? (
                                  <span className="text-[10px] font-black bg-amber-100 text-amber-900 border border-amber-300 px-2 py-0.5 rounded-full flex items-center gap-1">
                                    <Clock size={11} className="animate-spin" /> Por Validar Pago
                                  </span>
                                ) : isCompleted ? (
                                  <span className="text-[10px] font-black bg-slate-100 text-slate-700 px-2 py-0.5 rounded-full flex items-center gap-1">
                                    <CheckCircle2 size={11} className="text-slate-500" /> Entregado
                                  </span>
                                ) : isValidated ? (
                                  <span className="text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-300 px-2 py-0.5 rounded-full flex items-center gap-1">
                                    <CheckCircle2 size={11} className="text-emerald-600" /> Pago Validado
                                  </span>
                                ) : (
                                  <span className="text-[10px] font-black bg-amber-100 text-amber-900 border border-amber-300 px-2 py-0.5 rounded-full flex items-center gap-1">
                                    <Clock size={11} /> Por Cobrar
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Client & Address Info */}
                            <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 space-y-1.5 text-xs">
                              <div className="flex items-center justify-between">
                                <span className="font-bold text-slate-900 flex items-center gap-1.5">
                                  <User size={13} className="text-slate-500 shrink-0" />
                                  {session.customerName || 'Cliente'}
                                </span>
                                {session.customerPhone && (
                                  <a 
                                    href={`tel:${session.customerPhone}`}
                                    className="font-mono font-semibold text-indigo-600 hover:underline flex items-center gap-1 text-[11px]"
                                  >
                                    <Phone size={11} /> {session.customerPhone}
                                  </a>
                                )}
                              </div>

                              {!isPickup && (
                                <div className="space-y-0.5 text-[11px] text-slate-600 border-t border-slate-200/60 pt-1.5">
                                  <div className="flex items-center justify-between text-slate-800 font-semibold">
                                    <span className="flex items-center gap-1 text-amber-900">
                                      <MapPin size={12} className="text-amber-600 shrink-0" />
                                      {session.deliveryZoneName ? `Zona: ${session.deliveryZoneName}` : 'Zona General'}
                                    </span>
                                    {session.deliveryFee > 0 && (
                                      <span className="text-[10px] text-slate-500 font-mono">
                                        Envío: +${Number(session.deliveryFee).toFixed(2)}
                                      </span>
                                    )}
                                  </div>
                                  {session.customerAddress && (
                                    <p className="text-slate-600 leading-tight">
                                      {session.customerAddress}
                                    </p>
                                  )}
                                  {session.deliveryReference && (
                                    <p className="text-[10px] text-amber-800 bg-amber-50/70 p-1 rounded font-medium">
                                      Ref: {session.deliveryReference}
                                    </p>
                                  )}
                                  {(() => {
                                    const safeMapUrl = sanitizeExternalHttpUrl(session.whatsappLocation);
                                    return safeMapUrl ? (
                                      <a
                                        href={safeMapUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 text-[10px] text-emerald-700 font-bold hover:underline mt-0.5"
                                      >
                                        <ExternalLink size={10} /> Ubicación GPS / Mapa
                                      </a>
                                    ) : null;
                                  })()}
                                </div>
                              )}
                            </div>

                            {/* Driver Assignment Badge */}
                            {!isPickup && (
                              <div className="pt-0.5">
                                {session.assignedDriverName ? (
                                  <div className="flex items-center justify-between bg-amber-50/80 border border-amber-200/80 px-2.5 py-1.5 rounded-xl text-xs">
                                    <div className="flex items-center gap-1.5">
                                      <span className="text-amber-800 font-medium">Repartidor:</span>
                                      <span className="font-bold text-slate-900 flex items-center gap-1">
                                        🛵 {session.assignedDriverName}
                                      </span>
                                    </div>
                                    <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
                                      session.deliveryStatus === 'delivered'
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : session.deliveryStatus === 'in_transit'
                                          ? 'bg-sky-100 text-sky-800 animate-pulse'
                                          : 'bg-amber-100 text-amber-900'
                                    }`}>
                                      {session.deliveryStatus === 'delivered' ? '✓ Entregado' : session.deliveryStatus === 'in_transit' ? '🛵 En Ruta' : '⏳ Asignado'}
                                    </span>
                                  </div>
                                ) : (
                                  <div className="flex items-center justify-between bg-slate-50 border border-slate-100 px-2.5 py-1.5 rounded-xl text-[11px] text-slate-500">
                                    <span className="flex items-center gap-1">
                                      <Truck size={12} className="text-slate-400" /> Sin repartidor asignado
                                    </span>
                                    {onViewChange && (
                                      <button
                                        type="button"
                                        onClick={() => onViewChange('delivery_dispatch')}
                                        className="font-bold text-amber-600 hover:text-amber-700 hover:underline cursor-pointer"
                                      >
                                        Asignar ➔
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Payment summary */}
                            <div className="flex items-center justify-between pt-1">
                              <div>
                                <span className="text-[10px] uppercase font-bold text-slate-400 block">Total a Cobrar</span>
                                <span className="text-base font-black text-slate-900">
                                  {formatPrice(totalUSD)}
                                  <span className="text-xs text-slate-500 font-medium ml-1">
                                    (Bs. {totalBs.toFixed(2)})
                                  </span>
                                </span>
                              </div>

                              <div className="text-right">
                                <span className="text-[10px] uppercase font-bold text-slate-400 block">Método</span>
                                <span className="text-xs font-bold text-slate-700">
                                  {paymentMethodStr.toUpperCase()}
                                  {paymentRefStr && paymentRefStr !== 'N/A' && ` #${paymentRefStr}`}
                                </span>
                              </div>
                            </div>
                          </div>

                          {/* Action Buttons Footer */}
                          <div className="border-t border-slate-100 pt-3 flex flex-wrap gap-2">
                            {isPending ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => executeApprovePayment(session)}
                                  className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white py-2 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                                >
                                  <Check size={14} />
                                  <span>Aprobar Pago</span>
                                </button>
                                {(session.pendingPayment?.receiptImage || session.paymentReceiptImage) && (
                                  <button
                                    type="button"
                                    onClick={() => setViewingReceiptImage(session.pendingPayment?.receiptImage || session.paymentReceiptImage)}
                                    className="bg-slate-100 hover:bg-slate-200 text-slate-700 p-2 rounded-xl transition-colors cursor-pointer"
                                    title="Ver Comprobante"
                                  >
                                    <Eye size={15} />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmingSession({ session, type: 'reject' });
                                    setRejectionReasonInput('');
                                  }}
                                  className="bg-rose-50 hover:bg-rose-100 text-rose-600 py-2 px-2.5 rounded-xl font-bold text-xs transition-colors cursor-pointer"
                                  title="Rechazar"
                                >
                                  <X size={15} />
                                </button>
                              </>
                            ) : !isCompleted ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handlePrintDeliveryKitchenTicket(session)}
                                  className="bg-amber-500 hover:bg-amber-600 text-slate-950 py-2 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                                  title="Imprimir comanda térmica para cocina"
                                >
                                  <Printer size={14} />
                                  <span>Ticket</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => setViewingDeliveryOrder(session)}
                                  className="bg-slate-100 hover:bg-slate-200 text-slate-800 py-2 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                                  title="Ver detalle del pedido"
                                >
                                  <Eye size={14} />
                                  <span>Detalle</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => {
                                    if (session.paymentStatus !== 'validated') {
                                      handleStartCajaPayment(session);
                                    } else {
                                      handleMarkDeliveryAsDelivered(session);
                                    }
                                  }}
                                  className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white py-2 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                                >
                                  <CheckCircle2 size={14} />
                                  <span>{session.paymentStatus === 'validated' ? 'Entregado' : 'Cobrar y Entregar'}</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => setCancellingSessionModal({ session, reason: '', isSubmitting: false })}
                                  className="bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 py-2 px-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-1 transition-colors cursor-pointer"
                                  title="Anular pedido y restaurar inventario"
                                >
                                  <X size={14} />
                                  <span>Anular</span>
                                </button>
                              </>
                            ) : (
                              <div className="w-full flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => openReceiptTicketForSession(session)}
                                  className="flex-1 btn-brand py-2 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                                  title="Ver e imprimir comprobante del cliente"
                                >
                                  <Printer size={14} />
                                  <span>Ver Ticket</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setViewingCompletedSession(session)}
                                  className="bg-slate-100 hover:bg-slate-200 text-slate-700 py-2 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                                >
                                  <Eye size={14} />
                                  <span>Detalle</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCancellingSessionModal({
                                      session,
                                      reason: '',
                                      isSubmitting: false
                                    })
                                  }
                                  className="bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 py-2 px-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-1 transition-colors cursor-pointer"
                                  title="Anular factura y emitir Nota de Crédito"
                                >
                                  <X size={13} />
                                  <span>Anular / NC</span>
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          )}

          {activeTab === 'credits' && (
            <>
              <h3 className="font-bold text-lg flex items-center gap-2 border-b border-slate-100 pb-3">
                <span>Solicitudes de Crédito Pendientes</span>
                <span className="text-xs font-bold bg-rose-50 text-rose-600 px-2.5 py-0.5 rounded-full">
                  {creditSessions.length} esperando firma
                </span>
              </h3>

              {(settings as any)?.allowCashierCreditApproval === false && (
                <div className="bg-amber-50 border border-amber-200/90 p-4 rounded-2xl flex items-start gap-3 text-amber-900 text-xs shadow-xs">
                  <Lock size={18} className="text-amber-600 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <span className="font-extrabold block text-amber-950">Aprobación por Cajero Desactivada en Ajustes</span>
                    <p className="text-amber-800 leading-snug">
                      La validación de crédito por el cajero está actualmente <strong className="text-amber-950">desactivada</strong>. Las solicitudes solo pueden ser aprobadas por un Administrador. Puedes cambiar este comportamiento en <em>Ajustes &gt; Operaciones &amp; KDS</em>.
                    </p>
                  </div>
                </div>
              )}

              {creditSessions.length === 0 ? (
                <div className="bg-white rounded-[32px] p-12 text-center border border-slate-100 shadow-sm">
                  <CheckCircle2 size={48} className="mx-auto text-emerald-500 mb-4" />
                  <p className="font-bold text-lg text-slate-800">Cero Créditos Pendientes</p>
                  <p className="text-slate-400 text-sm mt-1">No hay solicitudes de financiamiento esperando por aprobación.</p>
                </div>
              ) : (
                <div className="space-y-6">
                  <AnimatePresence>
                    {creditSessions.map(session => (
                      <CreditApprovalCard 
                        key={session.id} 
                        session={session} 
                        exchangeRate={exchangeRate}
                        currentUser={currentUser}
                        onApprove={() => setConfirmingSession({ session, type: 'approve' })}
                        onReject={() => {
                          setConfirmingSession({ session, type: 'reject' });
                          setRejectionReasonInput('');
                        }}
                      />
                    ))}
                  </AnimatePresence>
                </div>
              )}
            </>
          )}

          {activeTab === 'daily_accounts' && (() => {
            const sourceList = dailyScope === 'all'
              ? allReconciledEntries
              : dailyScope === 'shift'
                ? validatedSessions
                : todayInvoicedAccounts;

            const filteredDaily = sourceList.filter((session) => {
              const isDel = isDeliverySession(session);
              if (dailyTypeFilter === 'dinein' && isDel) return false;
              if (dailyTypeFilter === 'delivery' && !isDel) return false;
              if (dailySearch.trim()) {
                const q = dailySearch.toLowerCase();
                const matchedTable = tables.find((t: any) => t.id === session.tableId);
                const haystack = [
                  session.customerName,
                  session.waiterName,
                  session.payment?.method,
                  session.payment?.reference,
                  session.payment?.creditClient?.nombre,
                  matchedTable ? `mesa ${matchedTable.number}` : '',
                  session.tableNumber ? `mesa ${session.tableNumber}` : '',
                  session.tableName || '',
                  session.id
                ].filter(Boolean).join(' ').toLowerCase();
                return haystack.includes(q);
              }
              return true;
            });

            // Total Facturado includes ALL invoiced sales (cash, digital, credit, etc.)
            const filteredInvoicedUSD = filteredDaily.reduce((sum, s) => {
              return sum + Number(s.payment?.totalUSD ?? s.totalAmount ?? 0);
            }, 0);
            const filteredCreditUSD = filteredDaily.reduce((sum, s) => {
              const m = (s.payment?.method || s.paymentMethod || '').toLowerCase();
              if (m !== 'credito') return sum;
              return sum + Number(s.payment?.totalUSD ?? s.totalAmount ?? 0);
            }, 0);

            return (
              <div className="space-y-4">
                {/* Header & Summary */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/80 shadow-xs">
                  <div>
                    <h3 className="font-black text-lg text-slate-900 flex items-center gap-2">
                      <FileText size={19} className="text-brand" />
                      <span>Cuentas Facturadas &amp; Tickets</span>
                      <span className="text-xs font-extrabold bg-brand-soft text-brand px-2.5 py-0.5 rounded-full">
                        {filteredDaily.length} {filteredDaily.length === 1 ? 'cuenta' : 'cuentas'}
                      </span>
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Lo facturado {dailyScope === 'today' ? 'hoy' : dailyScope === 'shift' ? 'en el turno activo' : 'en el historial'}. Haz clic en cualquier fila para abrir su ticket.
                    </p>
                  </div>
                  <div className="flex items-center gap-4 bg-slate-50 px-4 py-2.5 rounded-xl border border-slate-200/70">
                    <div>
                      <span className="text-[10px] uppercase font-extrabold text-slate-400 block">Total Facturado</span>
                      <span className="text-lg font-black text-slate-900">{formatPrice(filteredInvoicedUSD)}</span>
                      {filteredCreditUSD > 0 && (
                        <span className="text-[10px] font-bold text-purple-600 block">
                          Incluye {formatPrice(filteredCreditUSD)} a crédito
                        </span>
                      )}
                    </div>
                    <div className="h-7 w-px bg-slate-200" />
                    <div>
                      <span className="text-[10px] uppercase font-extrabold text-slate-400 block">Equivalente Bs.</span>
                      <span className="text-sm font-bold font-mono text-slate-600">Bs. {(filteredInvoicedUSD * exchangeRate).toFixed(2)}</span>
                    </div>
                  </div>
                </div>

                {/* Search, Filters & View Toggle (Lista / Tarjetas) */}
                <div className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
                  <div className="relative flex-1 max-w-md">
                    <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={dailySearch}
                      onChange={(e) => setDailySearch(e.target.value)}
                      placeholder="Buscar por cliente, mesa, mesero, método o ref..."
                      className="w-full pl-9 pr-8 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                    />
                    {dailySearch && (
                      <button
                        type="button"
                        onClick={() => setDailySearch('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex bg-slate-100 p-1 rounded-xl">
                      {[
                        { id: 'all', label: 'Todas' },
                        { id: 'dinein', label: 'Mesas' },
                        { id: 'delivery', label: 'Delivery / Llevar' }
                      ].map(f => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setDailyTypeFilter(f.id as any)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                            dailyTypeFilter === f.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex bg-slate-100 p-1 rounded-xl">
                      {[
                        { id: 'today', label: 'Hoy' },
                        { id: 'shift', label: 'Turno Activo' },
                        { id: 'all', label: 'Historial' }
                      ].map(sc => (
                        <button
                          key={sc.id}
                          type="button"
                          onClick={() => setDailyScope(sc.id as any)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                            dailyScope === sc.id ? 'tab-brand-active shadow-xs' : 'text-slate-500 hover:text-slate-800'
                          }`}
                        >
                          {sc.label}
                        </button>
                      ))}
                    </div>

                    {/* View Mode Toggle: Lista / Tarjetas */}
                    <div className="flex bg-slate-100 p-1 rounded-xl" title="Cambiar vista">
                      <button
                        type="button"
                        onClick={() => setDailyViewMode('list')}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 transition-all cursor-pointer ${
                          dailyViewMode === 'list' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                        }`}
                        title="Vista de Lista"
                      >
                        <List size={14} />
                        <span className="hidden sm:inline">Lista</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDailyViewMode('cards')}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 transition-all cursor-pointer ${
                          dailyViewMode === 'cards' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                        }`}
                        title="Vista de Tarjetas"
                      >
                        <LayoutGrid size={14} />
                        <span className="hidden sm:inline">Tarjetas</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Accounts Display (List or Cards) */}
                {filteredDaily.length === 0 ? (
                  <div className="bg-white rounded-3xl p-12 text-center border border-slate-200/80 shadow-xs">
                    <Receipt size={42} className="mx-auto text-slate-300 mb-3" />
                    <p className="font-bold text-base text-slate-800">No hay cuentas facturadas en este filtro</p>
                    <p className="text-xs text-slate-400 mt-1">
                      Las mesas y pedidos facturados aparecerán aquí con su ticket listo para imprimir.
                    </p>
                  </div>
                ) : dailyViewMode === 'list' ? (
                  <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-50/90 border-b border-slate-200/80 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                            <th className="py-3 px-4">Fecha / Hora</th>
                            <th className="py-3 px-4">Origen</th>
                            <th className="py-3 px-4">Cliente</th>
                            <th className="py-3 px-4 hidden md:table-cell">Mesero</th>
                            <th className="py-3 px-4">Método / Ref</th>
                            <th className="py-3 px-4 text-right">Facturado</th>
                            <th className="py-3 px-4 text-right">Ticket</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-xs">
                          {filteredDaily.map((session) => {
                            const isCredit = (session.payment?.method || session.paymentMethod) === 'credito';
                            const paidAccount = session.accounts?.find((a: any) => a.id === (session._accountId || session.payment?.accountId) || a.status === 'paid');
                            const displayName = isCredit
                              ? session.payment?.creditClient?.nombre || session.customerName || 'Cliente Crédito'
                              : session.customerName || paidAccount?.name || session.accounts?.[0]?.name || 'Cliente';

                            const isDel = isDeliverySession(session);
                            const matchedTable = tables.find((t: any) => t.id === session.tableId);
                            const tableLabel = isDel
                              ? (session.deliveryType === 'pickup' || session.type === 'pickup' ? 'Para Llevar' : 'Delivery')
                              : matchedTable
                                ? formatTableLabel(matchedTable.number)
                                : session.tableName
                                  ? formatTableLabel(session.tableName)
                                  : session.tableNumber
                                    ? formatTableLabel(session.tableNumber)
                                    : session.tableId && session.tableId.length < 10
                                      ? formatTableLabel(session.tableId)
                                      : 'Mesa';

                            const totalUSD = Number(session.payment?.totalUSD ?? session.totalAmount ?? 0);
                            const totalBs = totalUSD * exchangeRate;
                            const payMethod = session.payment?.method || session.paymentMethod || 'Pago';
                            const ts = session.payment?.timestamp || session.completedAt || session.createdAt || session.startTime;
                            const dateObj = ts ? new Date(ts) : null;
                            const timeStr = dateObj && !Number.isNaN(dateObj.getTime())
                              ? dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                              : 'N/A';
                            const dateStr = dateObj && !Number.isNaN(dateObj.getTime())
                              ? dateObj.toLocaleDateString('es-VE', { day: '2-digit', month: '2-digit' })
                              : '';

                            return (
                              <tr
                                key={session._entryKey || session.id}
                                onClick={() => {
                                  playClickSound();
                                  openReceiptTicketForSession(session);
                                }}
                                className="hover:bg-slate-50/90 transition-colors cursor-pointer group"
                              >
                                <td className="py-3 px-4 whitespace-nowrap text-slate-600 font-mono text-[11px]">
                                  <span className="font-bold text-slate-800">{timeStr}</span>
                                  {dailyScope !== 'today' && dateStr && (
                                    <span className="text-slate-400 ml-1.5">{dateStr}</span>
                                  )}
                                </td>
                                <td className="py-3 px-4 whitespace-nowrap">
                                  <span className="inline-flex items-center gap-1 font-bold text-[10px] uppercase bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md">
                                    {isDel ? (session.deliveryType === 'pickup' || session.type === 'pickup' ? '🛍️' : '🚚') : '🪑'} {tableLabel}
                                  </span>
                                  {session._isPartialPayment && (
                                    <span className="ml-1 font-extrabold text-[9px] uppercase bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded-md">
                                      Parcial
                                    </span>
                                  )}
                                </td>
                                <td className="py-3 px-4 font-bold text-slate-900 max-w-[180px] truncate group-hover:text-brand transition-colors">
                                  {displayName}
                                </td>
                                <td className="py-3 px-4 text-slate-500 hidden md:table-cell whitespace-nowrap">
                                  {session.waiterName || 'N/A'}
                                </td>
                                <td className="py-3 px-4 whitespace-nowrap">
                                  <div className="flex items-center gap-1.5">
                                    <span className={`px-2 py-0.5 rounded-md font-black text-[9px] uppercase tracking-wider ${
                                      isCredit ? 'bg-purple-50 text-purple-600' :
                                      isCopMethod(payMethod, session.payment?.currency) ? 'bg-amber-50 text-amber-800' :
                                      'bg-emerald-50 text-emerald-700'
                                    }`}>
                                      {isCopMethod(payMethod, session.payment?.currency) ? '🇨🇴 Pesos (COP)' : payMethod}
                                    </span>
                                    {session.payment?.reference && session.payment.reference !== 'N/A' && (
                                      <span className="text-[10px] font-mono text-slate-400 max-w-[110px] truncate">
                                        #{session.payment.reference}
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="py-3 px-4 text-right whitespace-nowrap">
                                  <span className="font-black text-slate-900 text-sm block">{formatPrice(totalUSD)}</span>
                                  {session.payment?.amountCOP ? (
                                    <span className="text-[10px] font-mono font-bold text-amber-700 block">{formatCOP(session.payment.amountCOP)}</span>
                                  ) : (
                                    <span className="text-[10px] font-mono text-slate-400">Bs. {totalBs.toFixed(2)}</span>
                                  )}
                                </td>
                                <td className="py-3 px-4 text-right whitespace-nowrap">
                                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg btn-brand text-[11px] font-bold">
                                    <Printer size={12} />
                                    <span>Ticket</span>
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                    {filteredDaily.map((session) => {
                      const isCredit = (session.payment?.method || session.paymentMethod) === 'credito';
                      const paidAccount = session.accounts?.find((a: any) => a.id === (session._accountId || session.payment?.accountId) || a.status === 'paid');
                      const displayName = isCredit
                        ? session.payment?.creditClient?.nombre || session.customerName || 'Cliente Crédito'
                        : session.customerName || paidAccount?.name || session.accounts?.[0]?.name || 'Cliente';

                      const isDel = isDeliverySession(session);
                      const matchedTable = tables.find((t: any) => t.id === session.tableId);
                      const tableLabel = isDel
                        ? (session.deliveryType === 'pickup' || session.type === 'pickup' ? '🛍️ Para Llevar' : '🚚 Delivery')
                        : matchedTable
                          ? `🪑 ${formatTableLabel(matchedTable.number)}`
                          : session.tableName
                            ? `🪑 ${formatTableLabel(session.tableName)}`
                            : session.tableNumber
                              ? `🪑 ${formatTableLabel(session.tableNumber)}`
                              : session.tableId && session.tableId.length < 10
                                ? `🪑 ${formatTableLabel(session.tableId)}`
                                : '🪑 Mesa';

                      const totalUSD = Number(session.payment?.totalUSD ?? session.totalAmount ?? 0);
                      const totalBs = totalUSD * exchangeRate;
                      const payMethod = session.payment?.method || session.paymentMethod || 'Pago';
                      const ts = session.payment?.timestamp || session.completedAt || session.createdAt || session.startTime;
                      const dateObj = ts ? new Date(ts) : null;
                      const timeStr = dateObj && !Number.isNaN(dateObj.getTime())
                        ? dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                        : 'N/A';
                      const dateStr = dateObj && !Number.isNaN(dateObj.getTime())
                        ? dateObj.toLocaleDateString('es-VE', { day: '2-digit', month: '2-digit' })
                        : '';

                      return (
                        <div
                          key={session._entryKey || session.id}
                          onClick={() => {
                            playClickSound();
                            openReceiptTicketForSession(session);
                          }}
                          className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs hover:shadow-md hover:border-slate-300 transition-all cursor-pointer flex flex-col justify-between gap-3 group"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-extrabold text-[10px] uppercase bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md">
                                  {tableLabel}
                                </span>
                                {session._isPartialPayment && (
                                  <span className="font-extrabold text-[9px] uppercase bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded-md">
                                    Pago Parcial
                                  </span>
                                )}
                              </div>
                              <p className="font-bold text-sm text-slate-900 truncate group-hover:text-brand transition-colors">
                                {displayName}
                              </p>
                              <p className="text-[11px] text-slate-500 truncate">
                                Mesero: <strong className="text-slate-700">{session.waiterName || 'N/A'}</strong> • {dateStr} {timeStr}
                              </p>
                            </div>
                            <div className="text-right shrink-0">
                              <span className="text-base font-black text-slate-900 block">
                                {formatPrice(totalUSD)}
                              </span>
                              {session.payment?.amountCOP ? (
                                <span className="text-[10px] font-mono font-bold text-amber-700 block">
                                  {formatCOP(session.payment.amountCOP)}
                                </span>
                              ) : (
                                <span className="text-[10px] font-mono text-slate-400 block">
                                  Bs. {totalBs.toFixed(2)}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className={`px-2 py-0.5 rounded-md font-black text-[9px] uppercase tracking-wider shrink-0 ${
                                isCredit ? 'bg-purple-50 text-purple-600' :
                                isCopMethod(payMethod, session.payment?.currency) ? 'bg-amber-50 text-amber-800' :
                                'bg-emerald-50 text-emerald-700'
                              }`}>
                                {isCopMethod(payMethod, session.payment?.currency) ? '🇨🇴 Pesos (COP)' : payMethod}
                              </span>
                              {session.payment?.reference && session.payment.reference !== 'N/A' && (
                                <span className="text-[10px] font-mono text-slate-400 truncate">
                                  #{session.payment.reference}
                                </span>
                              )}
                            </div>

                            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl btn-brand text-[11px] font-bold shrink-0">
                              <Printer size={12} />
                              <span>Ver Ticket</span>
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}

        </div>

        {/* Right column (recent logs - hidden on full-width Cuentas del Día tab) */}
        {activeTab !== 'daily_accounts' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="font-bold text-lg text-slate-800">
              Últimas Conciliadas ({validatedSessions.length})
            </h3>
            {validatedSessions.length > 0 && (
              <button
                type="button"
                onClick={() => setActiveTab('daily_accounts')}
                className="text-xs font-bold text-brand hover:underline cursor-pointer"
              >
                Ver todas →
              </button>
            )}
          </div>

          {validatedSessions.length === 0 ? (
            <p className="text-xs text-slate-400 italic py-4">No se han cerrado transacciones hoy.</p>
          ) : (
            <div className="space-y-3.5">
              {validatedSessions.slice(0, 15).map(session => {
                const isCredit = session.payment?.method === 'credito';
                const paidAccount = session.accounts?.find((a: any) => a.id === (session._accountId || session.payment?.accountId) || a.status === 'paid');
                const accountName = paidAccount ? paidAccount.name : (session.accounts?.[0]?.name || '');
                const displayName = isCredit 
                  ? session.payment?.creditClient?.nombre 
                  : session.customerName || accountName || 'Cliente';

                const isDelivery = isDeliverySession(session);
                const matchedTable = tables.find((t: any) => t.id === session.tableId);
                const tableLabel = isDelivery 
                  ? '🚚 Delivery' 
                  : matchedTable 
                    ? `🪑 ${formatTableLabel(matchedTable.number)}` 
                    : session.tableName 
                      ? `🪑 ${formatTableLabel(session.tableName)}` 
                      : session.tableNumber 
                        ? `🪑 ${formatTableLabel(session.tableNumber)}` 
                        : session.tableId && session.tableId.length < 10 
                          ? `🪑 ${formatTableLabel(session.tableId)}` 
                          : '🪑 Mesa';
                const waiterLabel = session.waiterName ? `👤 Mesero: ${session.waiterName}` : '👤 Mesero: N/A';
                const totalUSD = session.payment?.totalUSD || session.totalAmount || 0;
                const totalBs = totalUSD * exchangeRate;
                const payMethod = session.payment?.method || session.paymentMethod || 'Pago';

                return (
                  <div 
                    key={session._entryKey || session.id} 
                    onClick={() => {
                      playClickSound();
                      openReceiptTicketForSession(session);
                    }}
                    className="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm hover:border-slate-300 hover:shadow-md transition-all duration-200 cursor-pointer flex flex-col justify-between gap-2.5 group relative overflow-hidden text-left"
                    title="Clic para abrir el ticket de esta cuenta"
                  >
                    <div className="flex justify-between items-start">
                      <div className="space-y-0.5">
                        <span className="font-bold text-sm block text-slate-900 group-hover:text-brand transition-colors line-clamp-1">
                          {displayName}
                        </span>
                        
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-slate-500">
                          <span className="font-semibold bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded text-[9px] uppercase">
                            {tableLabel}
                          </span>
                          <span className="text-slate-400">
                            {waiterLabel}
                          </span>
                        </div>
                      </div>
                      
                      <div className="text-right">
                        <span className="text-sm font-black text-slate-900 block">
                          +{formatPrice(totalUSD)}
                        </span>
                        <span className="text-[9px] text-slate-400 font-medium font-mono block">
                          Bs. {totalBs.toFixed(2)}
                        </span>
                      </div>
                    </div>

                    <div className="flex justify-between items-center text-[10px] border-t border-slate-50 pt-2 text-slate-400">
                      <div className="flex items-center gap-1.5">
                        <span className={`px-1.5 py-0.5 rounded font-black text-[8px] uppercase tracking-wider ${
                          isCredit ? 'bg-purple-50 text-purple-600' : 'bg-emerald-50 text-emerald-600'
                        }`}>
                          {payMethod}
                        </span>
                        {session.payment?.reference && session.payment.reference !== 'N/A' && (
                          <span className="font-mono text-slate-500">
                            #{session.payment.reference}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-slate-400">
                          {session.payment?.timestamp 
                            ? new Date(session.payment.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                            : 'N/A'
                          }
                        </span>
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-brand-soft text-brand font-bold text-[10px]">
                          <Printer size={11} />
                          <span>Ticket</span>
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}

              {validatedSessions.length > 15 && (
                <button
                  type="button"
                  onClick={() => setActiveTab('daily_accounts')}
                  className="w-full py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors cursor-pointer"
                >
                  Ver todas las {validatedSessions.length} cuentas del día →
                </button>
              )}
            </div>
          )}
        </div>
        )}
      </div>
        </>
      )}

      {/* RECEIPT IMAGE INLINE VIEW */}
      {viewingReceiptImage && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-5 max-w-xl mx-auto w-full"
        >
          <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setViewingReceiptImage(null)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold transition-colors cursor-pointer"
              >
                <ArrowLeft size={14} /> Volver
              </button>
              <span className="font-extrabold text-sm text-slate-900">Comprobante de Pago Subido</span>
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4">
            <div className="aspect-square bg-slate-100 rounded-2xl overflow-hidden border border-slate-100">
              <img 
                src={viewingReceiptImage} 
                alt="Voucher Zoomed" 
                className="w-full h-full object-contain" 
              />
            </div>
          </div>
        </motion.div>
      )}

      {/* COMPLETED SESSION DETAILS INLINE VIEW */}
      {viewingCompletedSession && !viewingReceiptImage && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-5 max-w-3xl mx-auto w-full"
        >
          <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setViewingCompletedSession(null)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold transition-colors cursor-pointer"
              >
                <ArrowLeft size={14} /> Volver a Caja
              </button>
              <div>
                <span className="text-[10px] bg-indigo-50 text-indigo-700 font-black px-2 py-0.5 rounded uppercase tracking-wider">
                  Transacción Conciliada
                </span>
                <h3 className="text-lg font-black text-slate-900 leading-tight mt-0.5">
                  {(() => {
                    const isCredit = viewingCompletedSession.payment?.method === 'credito';
                    const paidAccount = viewingCompletedSession.accounts?.find((a: any) => a.id === viewingCompletedSession.payment?.accountId || a.status === 'paid');
                    const accountName = paidAccount ? paidAccount.name : (viewingCompletedSession.accounts?.[0]?.name || '');
                    return isCredit 
                      ? viewingCompletedSession.payment?.creditClient?.nombre 
                      : viewingCompletedSession.customerName || accountName || 'Cliente';
                  })()}
                </h3>
              </div>
            </div>
            <button 
              type="button"
              onClick={() => {
                const sess = viewingCompletedSession;
                const ords = completedSessionOrders;
                setViewingCompletedSession(null);
                openReceiptTicketForSession(sess, ords);
              }}
              className="btn-brand py-2.5 px-4 rounded-xl font-bold text-xs flex items-center gap-2 cursor-pointer"
            >
              <Printer size={14} />
              <span>Ver Ticket / Imprimir</span>
            </button>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/80 text-slate-800 text-left overflow-hidden">
            {/* Body */}
            <div className="p-5 sm:p-6 space-y-6">
                {/* General Session Info */}
                <div className="grid grid-cols-2 gap-4">
                  <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100">
                    <span className="text-[9px] text-slate-400 uppercase font-black block mb-1">Ubicación / Tipo</span>
                    <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      {viewingCompletedSession.type === 'delivery' || viewingCompletedSession.tableId === 'delivery' || viewingCompletedSession.tableId?.startsWith('delivery') 
                        ? '🚚 Delivery / Llevar' 
                        : (() => {
                            const matched = tables.find((t: any) => t.id === viewingCompletedSession.tableId);
                            if (matched) return `🪑 ${formatTableLabel(matched.number)}`;
                            if (viewingCompletedSession.tableName) return `🪑 ${formatTableLabel(viewingCompletedSession.tableName)}`;
                            if (viewingCompletedSession.tableNumber) return `🪑 ${formatTableLabel(viewingCompletedSession.tableNumber)}`;
                            if (viewingCompletedSession.tableId && viewingCompletedSession.tableId.length < 10) return `🪑 ${formatTableLabel(viewingCompletedSession.tableId)}`;
                            return '🪑 Mesa';
                          })()
                      }
                    </span>
                  </div>

                  <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100">
                    <span className="text-[9px] text-slate-400 uppercase font-black block mb-1">Mesero Atendente</span>
                    <span className="text-xs font-bold text-slate-800">
                      👤 {viewingCompletedSession.waiterName || 'No especificado'}
                    </span>
                  </div>

                  <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100">
                    <span className="text-[9px] text-slate-400 uppercase font-black block mb-1">Hora de Apertura</span>
                    <span className="text-xs font-medium text-slate-600">
                      {viewingCompletedSession.startTime 
                        ? new Date(viewingCompletedSession.startTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                        : 'N/A'
                      }
                    </span>
                  </div>

                  <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100">
                    <span className="text-[9px] text-slate-400 uppercase font-black block mb-1">Hora de Cierre</span>
                    <span className="text-xs font-semibold text-emerald-600">
                      {viewingCompletedSession.payment?.timestamp 
                        ? new Date(viewingCompletedSession.payment.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                        : 'N/A'
                      }
                    </span>
                  </div>
                </div>

                {/* Delivery details if delivery */}
                {(viewingCompletedSession.customerPhone || viewingCompletedSession.customerAddress) && (
                  <div className="space-y-3">
                    <h4 className="text-[10px] uppercase font-black tracking-widest text-slate-400">Datos de Contacto y Envío</h4>
                    <div className="bg-slate-50 p-5 rounded-2xl border border-slate-100 text-xs space-y-3">
                      {viewingCompletedSession.customerPhone && (
                        <div>
                          <span className="text-[9px] text-slate-400 uppercase font-black block mb-0.5">Teléfono</span>
                          <span className="font-bold text-slate-800">{viewingCompletedSession.customerPhone}</span>
                        </div>
                      )}
                      {viewingCompletedSession.deliveryZoneName && (
                        <div>
                          <span className="text-[9px] text-slate-400 uppercase font-black block mb-0.5">Zona de Delivery</span>
                          <span className="font-bold text-amber-900 bg-amber-50 px-2 py-0.5 rounded border border-amber-100">
                            🛵 {viewingCompletedSession.deliveryZoneName} (+${(viewingCompletedSession.deliveryFee || 0).toFixed(2)} USD)
                          </span>
                        </div>
                      )}
                      {viewingCompletedSession.customerAddress && (
                        <div>
                          <span className="text-[9px] text-slate-400 uppercase font-black block mb-0.5">Dirección</span>
                          <span className="font-medium text-slate-700 leading-relaxed">{viewingCompletedSession.customerAddress}</span>
                        </div>
                      )}
                      {viewingCompletedSession.deliveryReference && (
                        <div>
                          <span className="text-[9px] text-slate-400 uppercase font-black block mb-0.5">Punto de Referencia</span>
                          <span className="font-medium text-slate-600 italic">{viewingCompletedSession.deliveryReference}</span>
                        </div>
                      )}
                      {(() => {
                        const safeCompletedMapUrl = sanitizeExternalHttpUrl(
                          viewingCompletedSession.whatsappLocation || viewingCompletedSession.locationUrl
                        );
                        return safeCompletedMapUrl ? (
                          <div>
                            <span className="text-[9px] text-slate-400 uppercase font-black block mb-0.5">Ubicación GPS</span>
                            <a 
                              href={safeCompletedMapUrl} 
                              target="_blank" 
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-600 hover:underline"
                            >
                              📍 Abrir enlace de ubicación GPS
                            </a>
                          </div>
                        ) : null;
                      })()}
                    </div>
                  </div>
                )}

                {/* Payment summary */}
                <div className="space-y-3">
                  <h4 className="text-[10px] uppercase font-black tracking-widest text-slate-400">Información del Pago</h4>
                  <div className="bg-slate-50 p-5 rounded-2xl border border-slate-100 text-xs grid grid-cols-2 gap-4">
                    <div>
                      <span className="text-[9px] text-slate-400 uppercase font-black block mb-0.5">Método de Pago</span>
                      <span className="font-bold uppercase text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded">
                        {viewingCompletedSession.payment?.method || viewingCompletedSession.paymentMethod || 'Pago'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[9px] text-slate-400 uppercase font-black block mb-0.5">Referencia</span>
                      <span className="font-mono font-bold text-slate-800">
                        {viewingCompletedSession.payment?.reference ? `#${viewingCompletedSession.payment.reference}` : (viewingCompletedSession.paymentReference ? `#${viewingCompletedSession.paymentReference}` : 'Sin referencia')}
                      </span>
                    </div>
                    {(() => {
                      const safeReceiptHref = sanitizeReceiptHref(
                        viewingCompletedSession.paymentReceiptImage || viewingCompletedSession.payment?.receiptImage
                      );
                      return safeReceiptHref ? (
                        <div className="col-span-2 pt-2 border-t border-slate-200/60 flex items-center justify-between">
                          <span className="text-[9px] text-slate-400 uppercase font-black block">Comprobante de Pago</span>
                          <a 
                            href={safeReceiptHref} 
                            target="_blank" 
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-2.5 py-1 rounded-xl transition-colors"
                          >
                            📷 Ver Comprobante Adjunto
                          </a>
                        </div>
                      ) : null;
                    })()}
                  </div>
                </div>

                {/* Plates / Items detail */}
                <div className="space-y-3">
                  <h4 className="text-[10px] uppercase font-black tracking-widest text-slate-400">Platos y Consumos Solicitados</h4>
                  
                  {isLoadingCompletedOrders ? (
                    <div className="flex flex-col items-center justify-center py-8 text-slate-400 space-y-2">
                      <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-indigo-500"></div>
                      <span className="text-xs">Cargando platos...</span>
                    </div>
                  ) : completedSessionOrders.length === 0 ? (
                    <div className="bg-slate-50 p-6 rounded-2xl border border-slate-100 text-center text-slate-400 text-xs italic">
                      No se encontraron registros de platos ordenados.
                    </div>
                  ) : (
                    <div className="bg-slate-50 p-5 rounded-3xl border border-slate-100 space-y-3">
                      {completedSessionOrders.map((order) => (
                        <div 
                          key={order.id} 
                          className="flex justify-between items-start text-xs pb-3 border-b border-slate-200/50 last:border-0 last:pb-0"
                        >
                          <div className="space-y-0.5 text-left">
                            <div>
                              <span className="font-extrabold text-slate-900">{order.quantity || 1}x</span>{' '}
                              <span className="font-bold text-slate-800">{order.itemName}</span>
                            </div>
                            <span className="text-[9px] text-slate-400 block bg-slate-200/50 px-1.5 py-0.5 rounded-md w-fit">
                              Cuenta: {order.accountName || 'Única'}
                            </span>
                          </div>
                          
                          <div className="text-right">
                            <span className="font-mono font-bold text-slate-900 block">
                              {formatPrice((order.price || 0) * (order.quantity || 1))}
                            </span>
                            <span className="text-[9px] text-slate-400 block">
                              ({formatPrice(order.price || 0)} c/u)
                            </span>
                          </div>
                        </div>
                      ))}

                      {/* Summary calculations */}
                      <div className="pt-4 border-t border-slate-200/80 flex justify-between items-end">
                        <div>
                          <span className="text-[9px] text-slate-400 uppercase font-black block">Total Consumido</span>
                          <span className="text-2xl font-black text-indigo-600">
                            {formatPrice(viewingCompletedSession.payment?.totalUSD || viewingCompletedSession.totalAmount || 0)}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-[9px] text-slate-400 uppercase font-black block">En Bolívares</span>
                          <span className="text-sm font-bold text-slate-700">
                            {formatBs(toBolivares(viewingCompletedSession.payment?.totalUSD || viewingCompletedSession.totalAmount || 0))}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Footer Actions: Ver Ticket / Imprimir + Anular / NC + Cerrar */}
              <div className="p-5 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center gap-3">
                <button 
                  type="button"
                  onClick={() => setViewingCompletedSession(null)}
                  className="px-5 py-3 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 rounded-xl font-bold text-xs transition-colors cursor-pointer"
                >
                  Volver a Caja
                </button>
                {viewingCompletedSession.status !== 'cancelled' && viewingCompletedSession.paymentStatus !== 'voided' && (
                  <button
                    type="button"
                    onClick={() => {
                      const sess = viewingCompletedSession;
                      setViewingCompletedSession(null);
                      setCancellingSessionModal({
                        session: sess,
                        reason: '',
                        isSubmitting: false
                      });
                    }}
                    className="px-4 py-3 bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 rounded-xl font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <X size={14} />
                    <span>Anular / NC</span>
                  </button>
                )}
                <button 
                  type="button"
                  onClick={() => {
                    const sess = viewingCompletedSession;
                    const ords = completedSessionOrders;
                    setViewingCompletedSession(null);
                    openReceiptTicketForSession(sess, ords);
                  }}
                  className="flex-1 btn-brand py-3 px-5 rounded-xl font-bold text-xs flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Printer size={15} />
                  <span>Ver Ticket / Imprimir</span>
                </button>
              </div>
          </div>
        </motion.div>
      )}

      {/* THERMAL RECEIPT TICKET INLINE VIEW (SIN MODALS NI SCROLLBARS) */}
      {(viewingTicketData || isLoadingTicket) && !viewingReceiptImage && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-5 w-full"
        >
          <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  if (!isLoadingTicket) setViewingTicketData(null);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold transition-colors cursor-pointer"
              >
                <ArrowLeft size={14} /> Volver a Caja
              </button>
              <div>
                <h3 className={`text-base font-extrabold ${viewingTicketData?.isPreBill ? 'text-amber-800' : 'text-slate-900'}`}>
                  {viewingTicketData?.isPreBill ? 'Pre-Cuenta / Por Cobrar (No Pagado)' : 'Ticket / Comprobante de Compra'}
                </h3>
                <p className="text-xs text-slate-400">
                  {viewingTicketData?.isPreBill ? 'Estado de cuenta informativo previo al pago' : 'Vista térmica lista para imprimir o compartir'}
                </p>
              </div>
            </div>
          </div>

          <div className="max-w-md mx-auto pb-8 flex justify-center">
            {isLoadingTicket && !viewingTicketData ? (
              <div className="bg-white rounded-2xl border border-slate-200 px-6 py-5 flex items-center gap-3 text-slate-800 text-xs font-bold">
                <div className="w-5 h-5 border-2 border-slate-900 border-t-transparent rounded-full animate-spin" />
                <span>Generando pre-cuenta / ticket...</span>
              </div>
            ) : viewingTicketData ? (
              <div className="w-full">
                <ThermalReceiptTicket
                  data={viewingTicketData}
                  settings={settings}
                  exchangeRate={exchangeRate}
                  showActions={true}
                  onClose={() => setViewingTicketData(null)}
                />
              </div>
            ) : null}
          </div>
        </motion.div>
      )}

      {/* CONFIRMATION APPROVED/REJECTED INLINE VIEW */}
      {confirmingSession && !viewingReceiptImage && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-5 max-w-xl mx-auto w-full"
        >
          <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setConfirmingSession(null)}
                disabled={isProcessing}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold transition-colors cursor-pointer"
              >
                <ArrowLeft size={14} /> Volver a Caja
              </button>
              <h3 className="text-base font-black text-slate-900">
                {confirmingSession.type === 'approve' ? 'Validación de Pago' : 'Rechazar Transacción'}
              </h3>
            </div>
          </div>

          <div className="bg-white rounded-2xl p-6 sm:p-8 border border-slate-200/80 flex flex-col text-left">

              {confirmingSession.type === 'approve' ? (
                <>
                  <div className="w-12 h-12 bg-emerald-50 rounded-2xl flex items-center justify-center mb-4 text-emerald-600">
                    <Check size={24} />
                  </div>
                  <h3 className="text-lg font-black mb-2 text-slate-900">¿Aprobar Pago y Enviar a Cocina?</h3>
                  <p className="text-xs text-slate-500 mb-6 leading-relaxed">
                    Se validará la transacción de <strong className="text-slate-900">{formatPrice(confirmingSession.session.pendingPayment?.totalUSD || confirmingSession.session.totalAmount || 0)}</strong> ({formatBs(toBolivares(confirmingSession.session.pendingPayment?.totalUSD || confirmingSession.session.totalAmount || 0))}) para <strong>{
                      confirmingSession.session.pendingPayment?.creditClient?.nombre || 
                      confirmingSession.session.customerName || 
                      confirmingSession.session.accounts?.find((a: any) => a.id === confirmingSession.session.pendingPayment?.accountId || a.status === 'paid')?.name || 
                      confirmingSession.session.accounts?.[0]?.name || 
                      'Cliente'
                    }</strong>. 
                  </p>

                  <div className="flex gap-3">
                    <button
                      onClick={() => setConfirmingSession(null)}
                      className="flex-1 py-3.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs uppercase tracking-wider rounded-xl transition-colors cursor-pointer"
                      disabled={isProcessing}
                    >
                      Cancelar
                    </button>
                    <button
                      onClick={() => executeApprovePayment(confirmingSession.session)}
                      className="flex-1 py-3.5 px-4 bg-black hover:bg-emerald-600 text-white font-bold text-xs uppercase tracking-wider rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-lg shadow-black/10"
                      disabled={isProcessing}
                    >
                      {isProcessing ? (
                        <>
                          <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                          <span>Validando...</span>
                        </>
                      ) : (
                        <>
                          <Check size={14} />
                          <span>Sí, Validar</span>
                        </>
                      )}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="w-12 h-12 bg-rose-50 rounded-2xl flex items-center justify-center mb-4 text-rose-500">
                    <AlertCircle size={24} />
                  </div>
                  <h3 className="text-lg font-black mb-2 text-slate-900">Rechazar Transacción</h3>
                  <p className="text-xs text-slate-500 mb-4 leading-relaxed">
                    ¿Estás seguro de que deseas rechazar esta solicitud de <strong className="text-slate-900">{formatPrice(confirmingSession.session.pendingPayment?.totalUSD || confirmingSession.session.totalAmount || 0)}</strong>? El mesero recibirá la notificación de rechazo.
                  </p>

                  <div className="mb-6">
                    <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-2">Razón del rechazo (Opcional)</label>
                    <input
                      type="text"
                      value={rejectionReasonInput}
                      onChange={e => setRejectionReasonInput(e.target.value)}
                      placeholder="Ej. Comprobante ilegible, monto equivocado..."
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 outline-none focus:border-black font-medium text-xs text-slate-900"
                      disabled={isProcessing}
                      autoFocus
                    />
                  </div>

                  <div className="flex gap-3">
                    <button
                      onClick={() => setConfirmingSession(null)}
                      className="flex-1 py-3.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs uppercase tracking-wider rounded-xl transition-colors cursor-pointer"
                      disabled={isProcessing}
                    >
                      Cancelar
                    </button>
                    <button
                      onClick={() => executeRejectPayment(confirmingSession.session)}
                      className="flex-1 py-3.5 px-4 bg-rose-500 hover:bg-rose-600 text-white font-bold text-xs uppercase tracking-wider rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-lg shadow-rose-500/20"
                      disabled={isProcessing}
                    >
                      {isProcessing ? (
                        <>
                          <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                          <span>Rechazando...</span>
                        </>
                      ) : (
                        <>
                          <X size={14} />
                          <span>Rechazar Pago</span>
                        </>
                      )}
                    </button>
                  </div>
                </>
              )}
          </div>
        </motion.div>
      )}

      {/* VIEW DELIVERY DETAILS INLINE VIEW */}
      {viewingDeliveryOrder && !viewingReceiptImage && !viewingTicketData && !isLoadingTicket && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-5 max-w-3xl mx-auto w-full"
        >
          <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setViewingDeliveryOrder(null)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold transition-colors cursor-pointer"
              >
                <ArrowLeft size={14} /> Volver a Caja
              </button>
              <div>
                <span className="text-[10px] bg-amber-50 text-amber-800 font-black px-2 py-0.5 rounded uppercase tracking-wider">
                  {viewingDeliveryOrder.deliveryType === 'pickup' ? 'Retiro en Local' : 'Envío a Domicilio'}
                </span>
                <h3 className="text-lg font-black text-slate-900 leading-tight mt-0.5">
                  {viewingDeliveryOrder.customerName}
                </h3>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/80 text-slate-800 text-left overflow-hidden">
            {/* Body */}
            <div className="p-5 sm:p-6 space-y-6">
                {/* Status Indicator banner */}
                <div className="flex items-center justify-between p-4 bg-slate-50 rounded-2xl border border-slate-100">
                  <div className="flex items-center gap-2">
                    <Clock size={16} className="text-amber-500" />
                    <span className="text-xs font-bold text-slate-700">Estado del Pedido:</span>
                  </div>
                  <span className={`text-xs font-extrabold px-3 py-1 rounded-xl uppercase tracking-wider ${
                    viewingDeliveryOrder.paymentStatus === 'validated'
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-amber-100 text-amber-800'
                  }`}>
                    {viewingDeliveryOrder.paymentStatus === 'validated'
                      ? 'Pago Validado'
                      : String(viewingDeliveryOrder.paymentMethod || '').toLowerCase() === 'por_cobrar'
                        ? 'Por Cobrar al Entregar'
                        : 'Esperando Pago/Validación'}
                  </span>
                </div>

                {/* Customer Contact Card */}
                <div className="space-y-3">
                  <h4 className="text-[10px] uppercase font-black tracking-widest text-slate-400">Datos de Contacto y Envío</h4>
                  
                  <div className="grid grid-cols-2 gap-4">
                    <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100">
                      <span className="text-[9px] text-slate-400 uppercase font-black block mb-1">WhatsApp / Teléfono</span>
                      <a 
                        href={`https://wa.me/${viewingDeliveryOrder.customerPhone?.replace(/[^0-9]/g, '')}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs font-bold text-indigo-600 hover:underline flex items-center gap-1.5"
                      >
                        <Phone size={12} />
                        {viewingDeliveryOrder.customerPhone || 'Sin teléfono'}
                        <ExternalLink size={10} />
                      </a>
                    </div>

                    <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100">
                      <span className="text-[9px] text-slate-400 uppercase font-black block mb-1">Inicio de Sesión</span>
                      <span className="text-xs font-bold text-slate-800">
                        {new Date(viewingDeliveryOrder.startTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>

                    {viewingDeliveryOrder.deliveryType !== 'pickup' && viewingDeliveryOrder.customerAddress && (
                      <div className="col-span-2 bg-slate-50 p-4 rounded-2xl border border-slate-100">
                        <span className="text-[9px] text-slate-400 uppercase font-black block mb-1">Dirección de Entrega</span>
                        <div className="flex items-start gap-2 text-xs text-slate-700">
                          <MapPin size={14} className="text-rose-500 shrink-0 mt-0.5" />
                          <span className="font-medium leading-relaxed">{viewingDeliveryOrder.customerAddress}</span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Items Reciept summary */}
                <div className="space-y-3">
                  <h4 className="text-[10px] uppercase font-black tracking-widest text-slate-400">Productos del Pedido</h4>
                  
                  <div className="bg-slate-50 p-6 rounded-3xl border border-slate-100 space-y-3">
                    {deliveryOrders.map(order => (
                      <div key={order.id} className="flex justify-between items-start text-xs pb-2 border-b border-slate-200/50 last:border-0 last:pb-0">
                        <div>
                          <span className="font-extrabold text-slate-900">{order.quantity}x</span>{' '}
                          <span className="font-medium text-slate-700">{order.itemName}</span>
                          {Array.isArray(order.customOptions) && order.customOptions.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1">
                              {order.customOptions.map((co: any, cIdx: number) => (
                                <span key={cIdx} className="text-[10px] font-bold bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded">
                                  🛠️ {co.groupName ? `${co.groupName}: ` : ''}{co.name}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                        <span className="font-mono font-bold text-slate-900">
                          ${(order.price * order.quantity).toFixed(2)}
                        </span>
                      </div>
                    ))}

                    {Number(viewingDeliveryOrder.deliveryFee || 0) > 0 && !deliveryOrders.some(o => o?.isDeliveryFee) && (
                      <div className="flex justify-between items-center text-xs pt-2 border-t border-slate-200/50 text-amber-800 font-bold">
                        <span>🛵 Costo de Envío {viewingDeliveryOrder.deliveryZoneName ? `(${viewingDeliveryOrder.deliveryZoneName})` : ''}</span>
                        <span className="font-mono">+${Number(viewingDeliveryOrder.deliveryFee).toFixed(2)}</span>
                      </div>
                    )}

                    {deliveryOrders.length === 0 && (
                      <p className="text-xs text-slate-400 italic text-center py-2">Sin productos agregados todavía.</p>
                    )}

                    {/* Total info */}
                    {(deliveryOrders.length > 0 || Number(viewingDeliveryOrder.totalAmount || 0) > 0) && (() => {
                      const itemsSub = deliveryOrders.reduce((sum, o) => sum + ((Number(o.price) || 0) * (Number(o.quantity) || 1)), 0);
                      const fee = Number(viewingDeliveryOrder.deliveryFee || 0);
                      const hasFeeRow = deliveryOrders.some(o => o?.isDeliveryFee);
                      const computedDelTotal = itemsSub > 0
                        ? itemsSub + (hasFeeRow ? 0 : fee)
                        : Number(viewingDeliveryOrder.totalAmount || 0);
                      return (
                      <div className="pt-4 border-t border-slate-200 flex justify-between items-end">
                        <div>
                          <span className="text-[9px] text-slate-400 uppercase font-black block">Total del Pedido</span>
                          <span className="text-xl font-light text-slate-900">
                            ${computedDelTotal.toFixed(2)}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-[9px] text-slate-400 uppercase font-black block">En Bolívares</span>
                          <span className="text-sm font-bold text-slate-700">
                            Bs. {(computedDelTotal * exchangeRate).toFixed(2)}
                          </span>
                        </div>
                      </div>
                      );
                    })()}
                  </div>
                </div>

                {/* Payment info if present */}
                {viewingDeliveryOrder.paymentMethod && (
                  <div className="space-y-3">
                    <h4 className="text-[10px] uppercase font-black tracking-widest text-slate-400">Información del Pago Registrado</h4>
                    <div className="bg-slate-50 p-5 rounded-2xl border border-slate-100 text-xs grid grid-cols-2 gap-3 text-slate-700 text-left animate-fade-in">
                      <div>
                        <span className="text-[9px] text-slate-400 uppercase font-black block">Método</span>
                        <span className="font-bold uppercase text-slate-900">{viewingDeliveryOrder.paymentMethod}</span>
                      </div>
                      {viewingDeliveryOrder.paymentReference && (
                        <div>
                          <span className="text-[9px] text-slate-400 uppercase font-black block">Referencia</span>
                          <span className="font-mono font-bold text-slate-900">#{viewingDeliveryOrder.paymentReference}</span>
                        </div>
                      )}
                    </div>
                    {(viewingDeliveryOrder.paymentReceiptImage || viewingDeliveryOrder.pendingPayment?.receiptImage) && (
                      <button 
                        onClick={() => setViewingReceiptImage(viewingDeliveryOrder.paymentReceiptImage || viewingDeliveryOrder.pendingPayment?.receiptImage)}
                        className="w-full bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold py-3 px-4 rounded-xl flex items-center justify-center gap-2 transition-colors border border-slate-200"
                      >
                        <Eye size={14} />
                        Ver Imagen de Comprobante
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Action buttons */}
              <div className="p-8 bg-slate-50 border-t border-slate-100 flex flex-wrap sm:flex-nowrap gap-3">
                <button 
                  onClick={() => setViewingDeliveryOrder(null)}
                  className="bg-slate-200 hover:bg-slate-300 text-slate-700 px-5 py-4 rounded-xl font-bold text-sm transition-colors"
                >
                  Cerrar
                </button>
                <button
                  onClick={() => {
                    const formatted = deliveryOrders.map(o => ({
                      itemName: o.name || o.itemName || 'Platillo',
                      variantName: o.variantName || undefined,
                      quantity: o.quantity || 1,
                      note: o.notes || o.note || '',
                      excludedIngredients: o.excludedIngredients || [],
                      extras: o.extras || [],
                      customOptions: Array.isArray(o.customOptions)
                        ? o.customOptions.map((co: any) => ({ groupName: co.groupName, name: co.name }))
                        : undefined
                    }));
                    printKitchenTicket({
                      tableName: `DELIVERY/LLEVAR: ${viewingDeliveryOrder.customerName || 'Cliente'}`,
                      waiterName: currentUser?.name || localStorage.getItem('demo_user_name') || 'Caja',
                      timestamp: new Date().toISOString(),
                      items: formatted,
                      paperWidth: (settings as any)?.kitchenPaperWidth || '80mm',
                      restaurantName: (settings as any)?.restaurantName || 'BISTROFLOW'
                    });
                  }}
                  className="bg-amber-500 hover:bg-amber-600 text-slate-950 px-5 py-4 rounded-xl font-bold text-sm transition-colors flex items-center justify-center gap-2 shrink-0 shadow-md"
                  title="Imprimir comanda de cocina en formato térmico (80mm/58mm)"
                >
                  <Printer size={18} />
                  <span>Imprimir Comanda</span>
                </button>
                {viewingDeliveryOrder.paymentStatus !== 'validated' && (
                  <button
                    type="button"
                    onClick={() => openPreBillForSession(viewingDeliveryOrder, deliveryOrders)}
                    className="bg-amber-50 hover:bg-amber-100 text-amber-950 border border-amber-300 px-5 py-4 rounded-xl font-bold text-sm transition-colors flex items-center justify-center gap-2 shrink-0 cursor-pointer"
                    title="Ver o imprimir pre-cuenta sin marcar como pagado"
                  >
                    <Receipt size={17} className="text-amber-700" />
                    <span>Pre-Cuenta</span>
                  </button>
                )}
                {viewingDeliveryOrder.paymentStatus === 'validated' ? (
                  <button 
                    onClick={() => handleMarkDeliveryAsDelivered(viewingDeliveryOrder)}
                    className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white p-4 rounded-xl font-bold text-sm transition-all hover:scale-[1.02] flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/10 cursor-pointer"
                  >
                    <CheckCircle2 size={16} />
                    <span>Marcar como Entregado</span>
                  </button>
                ) : (
                  <button 
                    onClick={() => {
                      handleStartCajaPayment(viewingDeliveryOrder);
                      setViewingDeliveryOrder(null);
                    }}
                    className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white p-4 rounded-xl font-bold text-sm transition-all hover:scale-[1.02] flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/10 cursor-pointer"
                  >
                    <DollarSign size={16} />
                    <span>Cobrar y Entregar</span>
                  </button>
                )}
              </div>
          </div>
        </motion.div>
      )}

      {/* CAJA COMPREHENSIVE PAYMENT & CONFIRMATION INLINE VIEW */}
      {cajaPayingSession && !viewingReceiptImage && !viewingTicketData && !isLoadingTicket && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full flex flex-col relative text-left space-y-5"
        >
              {/* Header bar */}
              <div className="bg-white px-6 sm:px-8 py-5 border-b border-slate-200/80 flex items-center justify-between gap-4 shrink-0 flex-wrap shadow-xs">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setCajaPayingSession(null)}
                    disabled={isSubmittingCajaPayment}
                    className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <ArrowLeft size={15} />
                    <span>Atrás</span>
                  </button>

                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight">
                        Procesar Pago y Confirmación
                      </h3>
                      <span className="text-[9px] bg-slate-950 text-white font-black px-2 py-0.5 rounded-md uppercase tracking-wider">
                        PASO FINAL
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 font-medium">
                      {cajaPayingSession.type === 'delivery' || cajaPayingSession.deliveryType
                        ? `Delivery / Pick Up • ${cajaPayingSession.customerName || 'Cliente'}`
                        : `${formatTableLabel(cajaPayingSession.tableNumber || cajaPayingSession.tableId)} • Verificación de Cobro`
                      }
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      const rawBase = cajaPayingOrders.reduce((sum, o) => sum + ((Number(o?.price) || 0) * (Number(o?.quantity) || 1)), 0);
                      const fee = cajaPayingSession.deliveryFee && !cajaPayingOrders.some(o => o?.isDeliveryFee) ? Number(cajaPayingSession.deliveryFee || 0) : 0;
                      const basePlusFee = (rawBase > 0 ? rawBase : (Number(cajaPayingSession.totalAmount) || 0)) + fee;
                      const disc = Math.max(0, basePlusFee - cajaPayingTotalUSD);
                      openPreBillForSession(cajaPayingSession, cajaPayingOrders.length > 0 ? cajaPayingOrders : undefined, {
                        overrideDiscount: disc,
                        overrideTotal: cajaPayingTotalUSD
                      });
                    }}
                    className="px-3.5 py-2 bg-amber-50 hover:bg-amber-100 text-amber-950 border border-amber-300 rounded-xl font-extrabold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                    title="Imprimir o enviar Pre-Cuenta al cliente antes de cobrar"
                  >
                    <Printer size={14} className="text-amber-700" />
                    <span>Pre-Cuenta</span>
                  </button>
                  <div className="flex items-center gap-2 bg-emerald-50 text-emerald-800 border border-emerald-200 px-3.5 py-1.5 rounded-full text-xs font-bold">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                    <span>Turno: {activeShift ? activeShift.shiftName : 'Turno General'}</span>
                  </div>
                </div>
              </div>

              {/* Page Body - 2 Columns */}
              <div className="p-6 sm:p-8 space-y-6 flex-1 max-w-7xl w-full mx-auto">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
                  
                  {/* LEFT COLUMN: Hero card, Coupon, Payment Methods */}
                  <div className="space-y-5">
                    {/* Dark Hero Card */}
                    {(() => {
                      const igtfGloballyEnabledHero = (settings as any)?.igtfEnabled !== false;
                      const isMixtoHero = cajaPaymentMethod === 'mixto';
                      const isEligibleHero = !isMixtoHero && isIgtfEligibleMethod(cajaPaymentMethod, cajaPaymentCurrency, selectedCajaMethodObj);
                      const mixtoIgtfHero = isMixtoHero && cajaIncludeIgtf && igtfGloballyEnabledHero
                        ? Number(
                            cajaMixedPayments.reduce((sum, leg) => {
                              const legAmt = Math.max(0, Number(leg.amountUSD) || 0);
                              const legMeta = availableCajaPaymentMethods.find((m: any) => m.id === leg.method);
                              return sum + (isIgtfEligibleMethod(leg.method, legMeta?.currency, legMeta) ? legAmt * 0.03 : 0);
                            }, 0).toFixed(2)
                          )
                        : 0;
                      const igtfHeroUSD = isMixtoHero
                        ? mixtoIgtfHero
                        : (isEligibleHero && cajaIncludeIgtf && igtfGloballyEnabledHero
                            ? Number((cajaPayingTotalUSD * 0.03).toFixed(2))
                            : 0);
                      const hasAnyMixedIgtfLeg = isMixtoHero && cajaMixedPayments.some(leg => {
                        const legMeta = availableCajaPaymentMethods.find((m: any) => m.id === leg.method);
                        return isIgtfEligibleMethod(leg.method, legMeta?.currency, legMeta);
                      });
                      const heroGrandTotalUSD = Number((cajaPayingTotalUSD + igtfHeroUSD).toFixed(2));
                      return (
                    <div className="bg-[#0B1523] text-white rounded-3xl p-6 shadow-xl relative overflow-hidden">
                      <div className="absolute top-0 right-0 w-48 h-48 bg-indigo-500/10 rounded-full blur-2xl pointer-events-none" />

                      <div className="flex items-center justify-between mb-4 relative z-10">
                        <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                          RESUMEN TOTAL DE COMANDA
                        </span>
                        <span className="text-[10px] font-extrabold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 px-2.5 py-1 rounded-full font-mono">
                          1 {activeCurrency} = {exchangeRate.toFixed(2)} Bs
                        </span>
                      </div>

                      <div className="mb-4 relative z-10">
                        <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block mb-1">
                          {igtfHeroUSD > 0 ? `TOTAL CON IGTF 3% (${activeCurrency})` : `MONTO TOTAL (${activeCurrency})`}
                        </span>
                        <div className="text-4xl sm:text-5xl font-black text-white tracking-tight">
                          {formatPrice(heroGrandTotalUSD)}
                        </div>
                      </div>

                      {/* Breakdown rows: Subtotal, Delivery, 10% Servicio, 3% IGTF */}
                      <div className="mb-4 space-y-1.5 text-xs bg-white/5 border border-white/10 rounded-2xl p-3 relative z-10">
                        <div className="flex justify-between text-slate-300">
                          <span>Consumo / Subtotal</span>
                          <span className="font-mono font-bold">{formatPrice(cajaPayingBreakdown.itemsSubtotal)}</span>
                        </div>
                        {cajaPayingBreakdown.deliveryFee > 0 && (
                          <div className="flex justify-between text-amber-300">
                            <span>Envío / Delivery</span>
                            <span className="font-mono font-bold">+{formatPrice(cajaPayingBreakdown.deliveryFee)}</span>
                          </div>
                        )}
                        {cajaPayingBreakdown.couponDiscount > 0 && (
                          <div className="flex justify-between text-emerald-300">
                            <span>Cupón Descuento</span>
                            <span className="font-mono font-bold">-{formatPrice(cajaPayingBreakdown.couponDiscount)}</span>
                          </div>
                        )}
                        {isCajaServiceEligible && (
                          <div className="flex items-center justify-between pt-1 border-t border-white/10">
                            <label className="flex items-center gap-2 cursor-pointer text-slate-200 font-bold">
                              <input
                                type="checkbox"
                                checked={cajaIncludeService}
                                onChange={(e) => setCajaIncludeService(e.target.checked)}
                                className="w-3.5 h-3.5 rounded accent-emerald-500 cursor-pointer"
                              />
                              <span>Servicio ({serviceChargePercent}%)</span>
                            </label>
                            <span className="font-mono font-bold text-slate-100">
                              {cajaIncludeService ? `+${formatPrice(cajaPayingBreakdown.serviceUSD)}` : formatPrice(0)}
                            </span>
                          </div>
                        )}
                        {(isEligibleHero || hasAnyMixedIgtfLeg) && igtfGloballyEnabledHero && (
                          <div className="flex items-center justify-between pt-1 border-t border-white/10">
                            <label className="flex items-center gap-2 cursor-pointer text-amber-200 font-bold">
                              <input
                                type="checkbox"
                                checked={cajaIncludeIgtf}
                                onChange={(e) => setCajaIncludeIgtf(e.target.checked)}
                                className="w-3.5 h-3.5 rounded accent-amber-400 cursor-pointer"
                              />
                              <span>IGTF Divisas (3%)</span>
                            </label>
                            <span className="font-mono font-bold text-amber-300">
                              +{formatPrice(igtfHeroUSD)}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="bg-[#142338] border border-slate-700/60 rounded-2xl p-4 flex items-center justify-between relative z-10">
                        <div>
                          <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 block mb-0.5">
                            EQUIVALENTE BOLÍVARES (VES)
                          </span>
                          <span className="text-2xl font-black text-emerald-400 font-mono">
                            Bs. {(heroGrandTotalUSD * exchangeRate).toFixed(2)}
                          </span>
                        </div>
                        <Receipt size={26} className="text-slate-500 shrink-0" />
                      </div>

                      {isCopEnabledInSettings && (
                        <div className="mt-3 bg-amber-500/15 border border-amber-400/25 rounded-2xl p-3.5 flex items-center justify-between relative z-10">
                          <div>
                            <span className="text-[9px] font-black uppercase tracking-wider text-amber-200 block mb-0.5">
                              EQUIVALENTE PESOS (COP) • 1 {currencySymbol} = {copRate.toLocaleString('es-CO')} COP
                            </span>
                            <span className="text-xl font-black text-amber-300 font-mono">
                              {formatCOP(toCOP(heroGrandTotalUSD))}
                            </span>
                          </div>
                          <span className="text-xl">🇨🇴</span>
                        </div>
                      )}
                    </div>
                      );
                    })()}

                    {/* Coupon Box */}
                    <div className="bg-white rounded-2xl p-4 border border-slate-200/90 shadow-xs space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-black uppercase tracking-wider text-indigo-700 flex items-center gap-1.5">
                          <Ticket size={14} /> Cupón de Descuento
                        </span>
                        {cajaAppliedCoupon && (
                          <span className="text-[10px] font-extrabold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                            Aplicado: -{cajaAppliedCoupon.discountType === 'percentage' ? `${cajaAppliedCoupon.discountValue}%` : formatPrice(cajaAppliedCoupon.discountValue)}
                          </span>
                        )}
                      </div>

                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={cajaCouponCode}
                          onChange={e => {
                            setCajaCouponCode(e.target.value.toUpperCase());
                            setCajaCouponError(null);
                          }}
                          placeholder="CÓDIGO (EJ: BISTRO20)"
                          className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold uppercase tracking-wider outline-none focus:border-indigo-600 focus:bg-white"
                        />
                        {cajaAppliedCoupon ? (
                          <button
                            type="button"
                            onClick={() => {
                              setCajaAppliedCoupon(null);
                              setCajaCouponCode('');
                            }}
                            className="bg-rose-50 hover:bg-rose-100 text-rose-700 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer border border-rose-200"
                          >
                            Quitar
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              if (!cajaCouponCode.trim()) return;
                              const found = (coupons || []).find((c: any) => c.code?.toUpperCase() === cajaCouponCode.trim().toUpperCase() && c.isActive);
                              if (!found) {
                                setCajaCouponError('Cupón inválido o inactivo');
                                setCajaAppliedCoupon(null);
                                return;
                              }
                              setCajaAppliedCoupon(found);
                              setCajaCouponError(null);
                              playSuccessSound();
                            }}
                            className="bg-slate-900 hover:bg-black text-white px-4 py-2 rounded-xl text-xs font-black transition-colors cursor-pointer"
                          >
                            Aplicar
                          </button>
                        )}
                      </div>

                      {cajaCouponError && (
                        <p className="text-[10px] text-rose-600 font-bold">{cajaCouponError}</p>
                      )}
                    </div>

                    {/* 1. Payment Method Selector (Zero Fictitious — synced with Settings & Treasury) */}
                    <div className="bg-white rounded-2xl p-4 border border-slate-200/90 shadow-xs space-y-3">
                      <span className="text-[11px] font-black uppercase tracking-wider text-slate-800 block">
                        1. Selecciona Método de Pago
                      </span>

                      <div className="grid grid-cols-2 gap-2.5">
                        {availableCajaPaymentMethods.map((method: any) => {
                          const isSelected = cajaPaymentMethod === method.id;
                          const norm = normalizeMethodCode(method.id);
                          const badge = method.currency || (['pago_movil', 'punto', 'efectivo_bs', 'bank_transfer'].includes(norm) ? 'BS' : norm === 'credito' ? 'CRM' : '$');
                          const defaultCurr: 'Bs' | 'USD' | 'COP' =
                            method.currency === 'COP' || norm === 'pesos_cop'
                              ? 'COP'
                              : (method.currency === 'VES' || method.currency === 'Bs' || ['pago_movil', 'punto', 'efectivo_bs', 'bank_transfer'].includes(norm))
                                ? 'Bs'
                                : 'USD';
                          return (
                            <button
                              key={method.id}
                              type="button"
                              onClick={() => {
                                setCajaPaymentMethod(method.id);
                                if (method.id === 'mixto') {
                                  if (cajaMixedPayments.length < 2) {
                                    const singleChoices = availableCajaPaymentMethods.filter(
                                      (m: any) => m.id !== 'mixto' && m.id !== 'credito' && normalizeMethodCode(m.id) !== 'credito'
                                    );
                                    const m1 = singleChoices.find((m: any) => normalizeMethodCode(m.id) === 'cash') || singleChoices[0];
                                    const m2 = singleChoices.find((m: any) => m.id !== m1?.id && normalizeMethodCode(m.id) === 'pago_movil') || singleChoices.find((m: any) => m.id !== m1?.id) || m1;
                                    const half1 = Number((cajaPayingTotalUSD / 2).toFixed(2));
                                    const half2 = Number((cajaPayingTotalUSD - half1).toFixed(2));
                                    setCajaMixedPayments([
                                      {
                                        id: `mx-1-${Date.now()}`,
                                        method: m1?.id || 'cash',
                                        amountUSD: half1 > 0 ? String(half1) : '',
                                        reference: '',
                                        accountId: findAccountsForMethod(activeFinanceAccounts, m1?.id || 'cash', m1)[0]?.id || activeFinanceAccounts[0]?.id || '',
                                        senderBank: '',
                                        senderPhone: ''
                                      },
                                      {
                                        id: `mx-2-${Date.now()}`,
                                        method: m2?.id || 'pago_movil',
                                        amountUSD: half2 > 0 ? String(half2) : '',
                                        reference: '',
                                        accountId: findAccountsForMethod(activeFinanceAccounts, m2?.id || 'pago_movil', m2)[0]?.id || activeFinanceAccounts[0]?.id || '',
                                        senderBank: '',
                                        senderPhone: ''
                                      }
                                    ]);
                                  }
                                  return;
                                }
                                setCajaPaymentCurrency(defaultCurr);
                                if (norm === 'pesos_cop') {
                                  setCajaChangeCurrency('COP');
                                  setCajaChangeMethod('pesos_cop');
                                } else if (norm === 'efectivo_bs') {
                                  setCajaChangeCurrency('Bs');
                                  setCajaChangeMethod('efectivo_bs');
                                } else {
                                  setCajaChangeCurrency('USD');
                                  setCajaChangeMethod('efectivo_usd');
                                }
                              }}
                              className={`p-3 rounded-xl border text-left transition-all cursor-pointer relative flex flex-col justify-between h-16 ${
                                isSelected
                                  ? 'bg-[#0B1523] border-[#0B1523] text-white shadow-md'
                                  : 'bg-slate-50 hover:bg-white border-slate-200 text-slate-700'
                              }`}
                            >
                              <div className="flex items-center justify-between w-full">
                                <span className="text-base">{method.icon || '💳'}</span>
                                <span className={`text-[9px] font-black px-1.5 py-0.5 rounded ${
                                  isSelected ? 'bg-white/20 text-white' : 'bg-slate-200/80 text-slate-700'
                                }`}>
                                  {badge}
                                </span>
                              </div>
                              <span className="text-xs font-extrabold truncate">{method.name}</span>
                            </button>
                          );
                        })}
                      </div>

                      {cajaPaymentMethod !== 'credito' && cajaPaymentMethod !== 'mixto' && activeFinanceAccounts.length > 0 && (
                        <div className="pt-2 border-t border-slate-100 space-y-1">
                          <label className="text-[10px] font-black uppercase tracking-wider text-slate-500 block">
                            Banco / Caja Receptora (Tesorería)
                          </label>
                          <select
                            value={cajaReceivedAccountId}
                            onChange={e => setCajaReceivedAccountId(e.target.value)}
                            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-indigo-600 focus:bg-white cursor-pointer"
                          >
                            {!cajaReceivedAccountId && (
                              <option value="">
                                {candidateCajaReceivingAccounts.length === 0
                                  ? 'Sin cuenta específica vinculada (Seleccionar...)'
                                  : 'Seleccionar cuenta receptora...'}
                              </option>
                            )}
                            {candidateCajaReceivingAccounts.map(acc => (
                              <option key={acc.id} value={acc.id}>
                                ✓ {acc.name}{acc.bankOrDetail ? ` (${acc.bankOrDetail})` : ''}
                              </option>
                            ))}
                            {activeFinanceAccounts.some(a => !candidateCajaReceivingAccounts.some(c => c.id === a.id)) && (
                              <optgroup label="Otras cuentas / cajas registradas">
                                {activeFinanceAccounts
                                  .filter(a => !candidateCajaReceivingAccounts.some(c => c.id === a.id))
                                  .map(acc => (
                                    <option key={acc.id} value={acc.id}>
                                      {acc.name}{acc.bankOrDetail ? ` (${acc.bankOrDetail})` : ''}
                                    </option>
                                  ))}
                              </optgroup>
                            )}
                          </select>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* RIGHT COLUMN: Official Bank Details, Transaction Verification, CRM, Confirm */}
                  <div className="space-y-5">
                    {(() => {
                      const selectedCrmClientObj = (cajaCrmMode === 'existing' && cajaSelectedClientId)
                        ? clientsList.find(c => c.id === cajaSelectedClientId)
                        : null;
                      const availCajaAbono = Math.max(0, Number(selectedCrmClientObj?.creditBalance || 0));
                      const appliedCajaAbono = (cajaUseClientAbono && selectedCrmClientObj && availCajaAbono > 0 && cajaPaymentMethod !== 'credito')
                        ? Math.min(availCajaAbono, cajaPayingTotalUSD, Math.max(0, Number(cajaAppliedAbonoInput) || 0))
                        : 0;
                      const dueAfterCajaAbono = Math.max(0, Number((cajaPayingTotalUSD - appliedCajaAbono).toFixed(2)));
                      const isFullCajaAbono = appliedCajaAbono > 0 && dueAfterCajaAbono <= 0.005;
                      const cajaAbonoClientName = cajaCrmMode === 'new' && cajaNewClientName.trim()
                        ? cajaNewClientName.trim()
                        : (selectedCrmClientObj?.name || cajaPayingSession.customerName || '');

                      const normCajaMethod = normalizeMethodCode(cajaPaymentMethod);
                      const pmBank = selectedCajaMethodObj?.details?.bank || settings?.pagoMovilBanco || 'Banesco';
                      const pmPhone = selectedCajaMethodObj?.details?.phone || settings?.pagoMovilPhone || '0412-1234567';
                      const pmId = selectedCajaMethodObj?.details?.accountHolder || settings?.pagoMovilId || 'V-12345678';
                      const zEmail = selectedCajaMethodObj?.details?.email || settings?.zelleEmail || 'pagos@restaurante.com';
                      const zHolder = selectedCajaMethodObj?.details?.accountHolder || settings?.zelleName || 'BistroFlow Inversiones';
                      const isCopSelected = normCajaMethod === 'pesos_cop' || cajaPaymentCurrency === 'COP' || selectedCajaMethodObj?.currency === 'COP';

                      return (
                        <>
                          {appliedCajaAbono > 0 && (
                            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-2 text-xs">
                              <div>
                                <span className="font-black text-emerald-950 block">
                                  💰 Saldo a Favor CRM Aplicado: -{formatPrice(appliedCajaAbono)}
                                </span>
                                <span className="text-[11px] font-semibold text-emerald-800">
                                  {isFullCajaAbono
                                    ? 'La cuenta queda cubierta al 100% con el saldo a favor del cliente.'
                                    : `Restante por cobrar con ${selectedCajaMethodObj?.name || cajaPaymentMethod}: ${formatPrice(dueAfterCajaAbono)} (${formatBs(dueAfterCajaAbono * exchangeRate)})`}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setCajaUseClientAbono(false);
                                  setCajaAppliedAbonoInput('');
                                }}
                                className="px-2.5 py-1 bg-white border border-emerald-300 text-emerald-800 rounded-lg text-[10px] font-black uppercase cursor-pointer"
                              >
                                Quitar
                              </button>
                            </div>
                          )}

                          {/* Official Bank Info Card (Pago Móvil / Zelle / Custom Registered Details) */}
                          {!isFullCajaAbono && normCajaMethod === 'pago_movil' && (
                            <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-4 space-y-3">
                              <div className="flex items-center justify-between pb-2 border-b border-emerald-200/80">
                                <div className="flex items-center gap-2">
                                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                                  <span className="text-[11px] font-black text-emerald-950 uppercase tracking-wider">
                                    Datos {selectedCajaMethodObj?.name || 'Pago Móvil Oficial'}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const amt = (dueAfterCajaAbono * exchangeRate).toFixed(2);
                                    const text = `Banco: ${pmBank}\nTel: ${pmPhone}\nCédula: ${pmId}\nMonto: Bs. ${amt}`;
                                    navigator.clipboard?.writeText(text);
                                    showToast('📋 Datos de Pago Móvil copiados');
                                  }}
                                  className="px-2.5 py-1 bg-white hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-lg text-[10px] font-black uppercase tracking-wider flex items-center gap-1 transition-colors cursor-pointer"
                                >
                                  <Copy size={11} />
                                  <span>Copiar Datos 📋</span>
                                </button>
                              </div>

                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                                <div className="bg-white/80 p-2.5 rounded-xl border border-emerald-100">
                                  <span className="text-[9px] uppercase font-black text-slate-400 block mb-0.5">Banco</span>
                                  <span className="font-extrabold text-slate-900 block truncate">{pmBank}</span>
                                </div>
                                <div className="bg-white/80 p-2.5 rounded-xl border border-emerald-100">
                                  <span className="text-[9px] uppercase font-black text-slate-400 block mb-0.5">Teléfono</span>
                                  <span className="font-mono font-bold text-slate-900 block truncate">{pmPhone}</span>
                                </div>
                                <div className="bg-white/80 p-2.5 rounded-xl border border-emerald-100">
                                  <span className="text-[9px] uppercase font-black text-slate-400 block mb-0.5">Cédula / RIF</span>
                                  <span className="font-mono font-bold text-slate-900 block truncate">{pmId}</span>
                                </div>
                                <div className="bg-white/80 p-2.5 rounded-xl border border-emerald-100">
                                  <span className="text-[9px] uppercase font-black text-slate-400 block mb-0.5">Monto Total Bs</span>
                                  <span className="font-mono font-black text-emerald-700 block truncate">Bs. {(dueAfterCajaAbono * exchangeRate).toFixed(2)}</span>
                                </div>
                              </div>
                            </div>
                          )}

                          {!isFullCajaAbono && normCajaMethod === 'zelle' && (
                            <div className="bg-indigo-50/70 border border-indigo-200 rounded-2xl p-4 space-y-3">
                              <div className="flex items-center justify-between pb-2 border-b border-indigo-200/80">
                                <div className="flex items-center gap-2">
                                  <span className="w-2.5 h-2.5 rounded-full bg-indigo-500" />
                                  <span className="text-[11px] font-black text-indigo-950 uppercase tracking-wider">
                                    Datos {selectedCajaMethodObj?.name || 'Zelle Oficial'}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const text = `Zelle: ${zEmail}\nTitular: ${zHolder}\nMonto: ${formatPrice(dueAfterCajaAbono)} ${activeCurrency}`;
                                    navigator.clipboard?.writeText(text);
                                    showToast('📋 Datos de Zelle copiados');
                                  }}
                                  className="px-2.5 py-1 bg-white hover:bg-indigo-100 text-indigo-800 border border-indigo-300 rounded-lg text-[10px] font-black uppercase tracking-wider flex items-center gap-1 transition-colors cursor-pointer"
                                >
                                  <Copy size={11} />
                                  <span>Copiar Datos 📋</span>
                                </button>
                              </div>

                              <div className="grid grid-cols-2 gap-3 text-xs">
                                <div className="bg-white/80 p-2.5 rounded-xl border border-indigo-100">
                                  <span className="text-[9px] uppercase font-black text-slate-400 block mb-0.5">Correo Zelle</span>
                                  <span className="font-mono font-bold text-slate-900 block truncate">{zEmail}</span>
                                </div>
                                <div className="bg-white/80 p-2.5 rounded-xl border border-indigo-100">
                                  <span className="text-[9px] uppercase font-black text-slate-400 block mb-0.5">Titular</span>
                                  <span className="font-extrabold text-slate-900 block truncate">{zHolder}</span>
                                </div>
                              </div>
                            </div>
                          )}

                          {!isFullCajaAbono && !['pago_movil', 'zelle', 'cash', 'efectivo_bs', 'pesos_cop'].includes(normCajaMethod) && cajaPaymentMethod !== 'credito' && (selectedCajaMethodObj?.details?.bank || selectedCajaMethodObj?.details?.phone || selectedCajaMethodObj?.details?.email || selectedCajaMethodObj?.details?.accountHolder || selectedCajaMethodObj?.details?.notes) && (
                            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 text-xs space-y-1 text-slate-700">
                              <span className="font-black uppercase tracking-wider text-slate-900 block mb-1">Datos de {selectedCajaMethodObj?.name}</span>
                              {selectedCajaMethodObj?.details?.bank && <div><strong>Banco / Plataforma:</strong> {selectedCajaMethodObj.details.bank}</div>}
                              {selectedCajaMethodObj?.details?.phone && <div><strong>Teléfono / Cuenta:</strong> <span className="font-mono">{selectedCajaMethodObj.details.phone}</span></div>}
                              {selectedCajaMethodObj?.details?.email && <div><strong>Correo / Usuario:</strong> <span className="font-mono">{selectedCajaMethodObj.details.email}</span></div>}
                              {selectedCajaMethodObj?.details?.accountHolder && <div><strong>Titular:</strong> {selectedCajaMethodObj.details.accountHolder}</div>}
                              {selectedCajaMethodObj?.details?.notes && <div className="text-[11px] italic text-slate-500">{selectedCajaMethodObj.details.notes}</div>}
                            </div>
                          )}

                          {/* Pago Mixto Split Builder */}
                          {cajaPaymentMethod === 'mixto' && (() => {
                            const singleMethods = availableCajaPaymentMethods.filter(
                              (m: any) => m.id !== 'mixto' && m.id !== 'credito' && normalizeMethodCode(m.id) !== 'credito'
                            );
                            const sumAssigned = cajaMixedPayments.reduce((s, l) => s + (Number(l.amountUSD) || 0), 0);
                            const diffUSD = Number((cajaPayingTotalUSD - sumAssigned).toFixed(2));
                            return (
                              <div className="bg-white rounded-2xl p-5 border border-slate-200/90 shadow-xs space-y-4">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="text-[11px] font-black uppercase tracking-wider text-slate-800">
                                    2. División de Pago Mixto
                                  </span>
                                  <span className={`text-[10px] font-black px-2.5 py-1 rounded-full font-mono ${
                                    Math.abs(diffUSD) <= 0.01
                                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                      : 'bg-amber-50 text-amber-800 border border-amber-200'
                                  }`}>
                                    {Math.abs(diffUSD) <= 0.01
                                      ? '✓ Cuadrado'
                                      : diffUSD > 0
                                        ? `Faltan ${formatPrice(diffUSD)}`
                                        : `Excede ${formatPrice(Math.abs(diffUSD))}`}
                                  </span>
                                </div>

                                <div className="space-y-3">
                                  {cajaMixedPayments.map((leg, idx) => {
                                    const legMeta = singleMethods.find((m: any) => m.id === leg.method);
                                    const legNorm = normalizeMethodCode(leg.method);
                                    const legReqRef = legMeta ? Boolean(legMeta.requiresReference) : ['pago_movil', 'punto', 'zelle', 'bank_transfer'].includes(legNorm);
                                    const legAmt = Math.max(0, Number(leg.amountUSD) || 0);
                                    const legIgtf = cajaIncludeIgtf && (settings as any)?.igtfEnabled !== false && isIgtfEligibleMethod(leg.method, legMeta?.currency, legMeta)
                                      ? Number((legAmt * 0.03).toFixed(2))
                                      : 0;
                                    return (
                                      <div key={leg.id} className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3 space-y-2.5">
                                        <div className="flex items-center justify-between gap-2">
                                          <span className="text-[10px] font-black uppercase text-slate-500">Pago #{idx + 1}</span>
                                          <div className="flex items-center gap-2">
                                            {Math.abs(diffUSD) > 0.01 && diffUSD > 0 && (
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  setCajaMixedPayments(prev => prev.map(p => p.id === leg.id
                                                    ? { ...p, amountUSD: String(Number((legAmt + diffUSD).toFixed(2))) }
                                                    : p
                                                  ));
                                                }}
                                                className="text-[10px] font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 px-2 py-0.5 rounded-lg cursor-pointer"
                                              >
                                                Completar resto
                                              </button>
                                            )}
                                            {cajaMixedPayments.length > 2 && (
                                              <button
                                                type="button"
                                                onClick={() => setCajaMixedPayments(prev => prev.filter(p => p.id !== leg.id))}
                                                className="text-[10px] font-bold text-rose-600 hover:bg-rose-50 px-2 py-0.5 rounded-lg cursor-pointer"
                                              >
                                                Quitar
                                              </button>
                                            )}
                                          </div>
                                        </div>

                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                          <div>
                                            <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Método</label>
                                            <select
                                              value={leg.method}
                                              onChange={e => {
                                                const newMethodId = e.target.value;
                                                const newMeta = singleMethods.find((m: any) => m.id === newMethodId);
                                                const suggestedAcc = findAccountsForMethod(activeFinanceAccounts, newMethodId, newMeta)[0]?.id || activeFinanceAccounts[0]?.id || '';
                                                setCajaMixedPayments(prev => prev.map(p => p.id === leg.id ? { ...p, method: newMethodId, accountId: suggestedAcc } : p));
                                              }}
                                              className="w-full bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-bold text-slate-800 outline-none focus:border-indigo-600 cursor-pointer"
                                            >
                                              {singleMethods.map((m: any) => (
                                                <option key={m.id} value={m.id}>{m.name}</option>
                                              ))}
                                            </select>
                                          </div>
                                          <div>
                                            <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Monto Base ({currencySymbol})</label>
                                            <NumericInput
                                              step="0.01"
                                              min="0"
                                              value={leg.amountUSD}
                                              onChange={e => setCajaMixedPayments(prev => prev.map(p => p.id === leg.id ? { ...p, amountUSD: e.target.value } : p))}
                                              placeholder="0.00"
                                              className="w-full bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-mono font-bold text-slate-900 outline-none focus:border-indigo-600"
                                            />
                                            <span className="text-[10px] text-slate-500 font-mono block mt-0.5">
                                              {formatBs(legAmt * exchangeRate)}{legIgtf > 0 ? ` · +IGTF ${formatPrice(legIgtf)}` : ''}
                                            </span>
                                          </div>
                                        </div>

                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                          {activeFinanceAccounts.length > 0 && (
                                            <div>
                                              <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Caja / Banco</label>
                                              <select
                                                value={leg.accountId}
                                                onChange={e => setCajaMixedPayments(prev => prev.map(p => p.id === leg.id ? { ...p, accountId: e.target.value } : p))}
                                                className="w-full bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-bold text-slate-800 outline-none focus:border-indigo-600 cursor-pointer"
                                              >
                                                {activeFinanceAccounts.map(acc => (
                                                  <option key={acc.id} value={acc.id}>{acc.name}</option>
                                                ))}
                                              </select>
                                            </div>
                                          )}
                                          {legReqRef && (
                                            <div>
                                              <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Nº de Referencia <span className="text-rose-500">*</span></label>
                                              <input
                                                type="text"
                                                value={leg.reference}
                                                onChange={e => setCajaMixedPayments(prev => prev.map(p => p.id === leg.id ? { ...p, reference: e.target.value } : p))}
                                                placeholder="Ej. 849201"
                                                className="w-full bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-mono font-bold text-slate-900 outline-none focus:border-indigo-600"
                                              />
                                            </div>
                                          )}
                                        </div>

                                        {legNorm === 'pago_movil' && (
                                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                            <div>
                                              <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Banco Emisor</label>
                                              <select
                                                value={leg.senderBank || ''}
                                                onChange={e => setCajaMixedPayments(prev => prev.map(p => p.id === leg.id ? { ...p, senderBank: e.target.value } : p))}
                                                className="w-full bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-bold text-slate-800 outline-none focus:border-indigo-600 cursor-pointer"
                                              >
                                                <option value="">Seleccionar banco...</option>
                                                {VE_PAGO_MOVIL_BANKS.map(b => <option key={b} value={b}>{b}</option>)}
                                              </select>
                                            </div>
                                            <div>
                                              <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Teléfono del Cliente</label>
                                              <input
                                                type="tel"
                                                value={leg.senderPhone || ''}
                                                onChange={e => setCajaMixedPayments(prev => prev.map(p => p.id === leg.id ? { ...p, senderPhone: e.target.value } : p))}
                                                placeholder="0414-1234567"
                                                className="w-full bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-mono font-bold text-slate-900 outline-none focus:border-indigo-600"
                                              />
                                            </div>
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>

                                <button
                                  type="button"
                                  onClick={() => {
                                    const fallback = singleMethods[0];
                                    const rem = Math.max(0, Number((cajaPayingTotalUSD - sumAssigned).toFixed(2)));
                                    setCajaMixedPayments(prev => [
                                      ...prev,
                                      {
                                        id: `mx-${Date.now()}-${prev.length}`,
                                        method: fallback?.id || 'cash',
                                        amountUSD: rem > 0 ? String(rem) : '',
                                        reference: '',
                                        accountId: findAccountsForMethod(activeFinanceAccounts, fallback?.id || 'cash', fallback)[0]?.id || activeFinanceAccounts[0]?.id || '',
                                        senderBank: '',
                                        senderPhone: ''
                                      }
                                    ]);
                                  }}
                                  className="w-full py-2.5 rounded-xl border border-dashed border-slate-300 hover:border-slate-500 bg-slate-50 hover:bg-slate-100 text-xs font-extrabold text-slate-700 cursor-pointer"
                                >
                                  + Agregar otro método de pago
                                </button>
                              </div>
                            );
                          })()}

                          {/* 2. Transaction Verification Box */}
                          {!isFullCajaAbono && cajaPaymentMethod !== 'credito' && cajaPaymentMethod !== 'mixto' && (
                            <div className="bg-white rounded-2xl p-5 border border-slate-200/90 shadow-xs space-y-4">
                              <span className="text-[11px] font-black uppercase tracking-wider text-slate-800 block">
                                2. Verificación de Transacción
                              </span>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                  <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                                    Moneda Recibida
                                  </label>
                                  <select
                                    value={cajaPaymentCurrency}
                                    onChange={e => setCajaPaymentCurrency(e.target.value as 'Bs' | 'USD' | 'COP')}
                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-indigo-600 focus:bg-white cursor-pointer"
                                  >
                                    <option value="Bs">Bolívares (Bs)</option>
                                    <option value="USD">{activeCurrency === 'EUR' ? 'Euros (€ EUR)' : activeCurrency === 'USDT' ? 'USDT (Cripto)' : 'Dólares ($ USD)'}</option>
                                    <option value="COP">Pesos Colombianos (COP)</option>
                                  </select>
                                </div>

                                <div>
                                  <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                                    Nº de Referencia {(selectedCajaMethodObj?.requiresReference ?? ['pago_movil', 'punto', 'zelle', 'bank_transfer'].includes(normCajaMethod)) && <span className="text-rose-500">*</span>}
                                  </label>
                                  <input
                                    type="text"
                                    value={cajaPaymentRef}
                                    onChange={e => setCajaPaymentRef(e.target.value)}
                                    placeholder="Ej. 849201"
                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold font-mono text-slate-900 outline-none focus:border-indigo-600 focus:bg-white"
                                  />
                                </div>
                              </div>

                              {normCajaMethod === 'pago_movil' && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                                  <div>
                                    <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                                      Banco Emisor
                                    </label>
                                    <select
                                      value={cajaPagoMovilBank}
                                      onChange={e => setCajaPagoMovilBank(e.target.value)}
                                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-indigo-600 focus:bg-white cursor-pointer"
                                    >
                                      <option value="">Seleccionar banco...</option>
                                      {VE_PAGO_MOVIL_BANKS.map(bank => (
                                        <option key={bank} value={bank}>{bank}</option>
                                      ))}
                                    </select>
                                  </div>
                                  <div>
                                    <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                                      Teléfono Emisor del Cliente
                                    </label>
                                    <input
                                      type="tel"
                                      value={cajaPagoMovilPhone}
                                      onChange={e => setCajaPagoMovilPhone(e.target.value)}
                                      placeholder="Ej. 0414-1234567"
                                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold font-mono text-slate-900 outline-none focus:border-indigo-600 focus:bg-white"
                                    />
                                  </div>
                                </div>
                              )}

                              {/* COP Calculator if pesos_cop or COP currency */}
                              {isCopSelected && (() => {
                                const copIgtfUSD = (cajaIncludeIgtf && (settings as any)?.igtfEnabled !== false && isIgtfEligibleMethod(cajaPaymentMethod, 'COP', selectedCajaMethodObj))
                                  ? Number((dueAfterCajaAbono * 0.03).toFixed(2))
                                  : 0;
                                const totalCopDue = Math.round(toCOP(dueAfterCajaAbono + copIgtfUSD));
                                const receivedCop = Math.round(Number(String(cajaCashReceivedCOP).replace(/[^0-9]/g, '')) || 0);
                                const changeCop = receivedCop - totalCopDue;
                                const changeUsdFromCop = changeCop > 0 ? changeCop / (copRate > 0 ? copRate : 4000) : 0;
                                return (
                                  <div className="bg-amber-50/75 border border-amber-200 rounded-2xl p-4 space-y-3">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <span className="text-[10px] font-black uppercase tracking-wider text-amber-950">
                                        🇨🇴 Cobro en Pesos COP (Tasa: {copRate.toLocaleString('es-CO')} / {currencySymbol}){copIgtfUSD > 0 ? ' · +3% IGTF' : ''}
                                      </span>
                                      <span className="text-xs font-black font-mono text-amber-950 bg-white px-2.5 py-1 rounded-lg border border-amber-200">
                                        Total: {formatCOP(totalCopDue)}
                                      </span>
                                    </div>

                                    <div className="flex flex-wrap gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => setCajaCashReceivedCOP(String(totalCopDue))}
                                        className="px-2.5 py-1 bg-amber-600 text-white rounded text-[10px] font-black cursor-pointer"
                                      >
                                        Exacto
                                      </button>
                                      {[10000, 20000, 50000, 100000].map(bill => (
                                        <button
                                          key={bill}
                                          type="button"
                                          onClick={() => setCajaCashReceivedCOP(prev => String((Number(String(prev).replace(/[^0-9]/g, '')) || 0) + bill))}
                                          className="px-2 py-1 bg-white hover:bg-amber-100 text-amber-900 border border-amber-200 rounded text-[10px] font-bold transition-colors cursor-pointer"
                                        >
                                          +${(bill / 1000).toFixed(0)}k
                                        </button>
                                      ))}
                                      {cajaCashReceivedCOP && (
                                        <button
                                          type="button"
                                          onClick={() => setCajaCashReceivedCOP('')}
                                          className="px-2 py-1 bg-slate-100 text-slate-600 rounded text-[10px] font-bold cursor-pointer"
                                        >
                                          Limpiar
                                        </button>
                                      )}
                                    </div>

                                    <div>
                                      <label className="text-[10px] font-bold text-slate-600 uppercase block mb-1">
                                        Pesos Recibidos del Cliente (COP)
                                      </label>
                                      <NumericInput
                                        allowDecimal={false}
                                        step="100"
                                        min="0"
                                        value={cajaCashReceivedCOP}
                                        onChange={e => setCajaCashReceivedCOP(e.target.value)}
                                        placeholder={String(totalCopDue)}
                                        className="w-full bg-white border border-amber-200 rounded-xl px-3 py-2 text-sm font-bold text-slate-900 outline-none focus:border-amber-600 font-mono"
                                      />
                                    </div>

                                    {receivedCop > 0 && (
                                      <div className="pt-2 border-t border-amber-200/70 flex items-center justify-between text-xs">
                                        <span className="font-extrabold text-amber-950">
                                          {changeCop >= 0 ? 'Vuelto a devolver (COP):' : 'Faltante por pagar:'}
                                        </span>
                                        <span className={`font-black px-2.5 py-1 rounded-lg border font-mono ${
                                          changeCop >= 0 ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-rose-50 text-rose-700 border-rose-200'
                                        }`}>
                                          {formatCOP(Math.abs(changeCop))}
                                        </span>
                                      </div>
                                    )}

                                    {changeUsdFromCop > 0.005 && (
                                      <div className="bg-white border border-amber-200 rounded-xl p-3 space-y-2">
                                        <VueltoDeliverySelector
                                          changeUSD={changeUsdFromCop}
                                          currentRateBs={exchangeRate}
                                          changeCurrency={cajaChangeCurrency}
                                          onChangeCurrency={setCajaChangeCurrency}
                                          changeMethod={cajaChangeMethod}
                                          onChangeMethod={setCajaChangeMethod}
                                          vueltoPhone={cajaVueltoPhone}
                                          onChangeVueltoPhone={setCajaVueltoPhone}
                                          vueltoBank={cajaVueltoBank}
                                          onChangeVueltoBank={setCajaVueltoBank}
                                          vueltoIdNumber={cajaVueltoIdNumber}
                                          onChangeVueltoIdNumber={setCajaVueltoIdNumber}
                                          vueltoRef={cajaVueltoRef}
                                          onChangeVueltoRef={setCajaVueltoRef}
                                          isCopEnabled={isCopEnabledInSettings}
                                          receivedMethodLabel="COP"
                                          availableMethods={availableCajaPaymentMethods}
                                          financeAccounts={activeFinanceAccounts}
                                          selectedChangeAccountId={cajaChangeAccountId}
                                          onChangeSelectedAccountId={setCajaChangeAccountId}
                                          changePaymentMethodId={cajaChangeMethodId}
                                          onChangePaymentMethodId={(id, name) => {
                                            setCajaChangeMethodId(id);
                                            setCajaChangeMethodName(name || '');
                                          }}
                                          showAccountPicker={true}
                                          allowAbono={true}
                                          abonoClientId={cajaCrmMode === 'existing' ? cajaSelectedClientId : (cajaCrmMode === 'new' && cajaNewClientName.trim() ? 'new' : '')}
                                          abonoClientName={cajaAbonoClientName}
                                          onRequestSelectAbonoClient={() => setCajaCrmMode('existing')}
                                          businessDefaultBank={settings?.pagoMovilBanco}
                                        />
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}

                              {/* Cash Calculator if divisa / cash (USD/EUR/USDT) */}
                              {normCajaMethod === 'cash' && !isCopSelected && (() => {
                                const igtfDueUSD = cajaIncludeIgtf && (settings as any)?.igtfEnabled !== false
                                  ? Number((dueAfterCajaAbono * 0.03).toFixed(2))
                                  : 0;
                                const totalCashWithIgtfUSD = Number((dueAfterCajaAbono + igtfDueUSD).toFixed(2));
                                return (
                                <DivisaCashCalculator
                                  totalUSD={totalCashWithIgtfUSD}
                                  baseTotalUSD={dueAfterCajaAbono}
                                  igtfUSD={igtfDueUSD}
                                  currentRateBs={exchangeRate}
                                  cashReceivedUSD={Number(cajaCashReceivedUSD) || 0}
                                  onChangeCashReceivedUSD={(val) => setCajaCashReceivedUSD(val > 0 ? String(val) : '')}
                                  changeCurrency={cajaChangeCurrency}
                                  onChangeCurrency={setCajaChangeCurrency}
                                  changeMethod={cajaChangeMethod}
                                  onChangeMethod={setCajaChangeMethod}
                                  vueltoPhone={cajaVueltoPhone}
                                  onChangeVueltoPhone={setCajaVueltoPhone}
                                  vueltoBank={cajaVueltoBank}
                                  onChangeVueltoBank={setCajaVueltoBank}
                                  vueltoIdNumber={cajaVueltoIdNumber}
                                  onChangeVueltoIdNumber={setCajaVueltoIdNumber}
                                  vueltoRef={cajaVueltoRef}
                                  onChangeVueltoRef={setCajaVueltoRef}
                                  isCopEnabled={isCopEnabledInSettings}
                                  availableMethods={availableCajaPaymentMethods}
                                  financeAccounts={activeFinanceAccounts}
                                  selectedChangeAccountId={cajaChangeAccountId}
                                  onChangeSelectedAccountId={setCajaChangeAccountId}
                                  changePaymentMethodId={cajaChangeMethodId}
                                  onChangePaymentMethodId={(id, name) => {
                                    setCajaChangeMethodId(id);
                                    setCajaChangeMethodName(name || '');
                                  }}
                                  showAccountPicker={true}
                                  allowAbono={true}
                                  abonoClientId={cajaCrmMode === 'existing' ? cajaSelectedClientId : (cajaCrmMode === 'new' && cajaNewClientName.trim() ? 'new' : '')}
                                  abonoClientName={cajaAbonoClientName}
                                  onRequestSelectAbonoClient={() => setCajaCrmMode('existing')}
                                  businessDefaultBank={settings?.pagoMovilBanco}
                                />
                                );
                              })()}

                              {/* Cash Calculator if Efectivo Bs */}
                              {normCajaMethod === 'efectivo_bs' && (() => {
                                const targetBs = toBolivares(dueAfterCajaAbono);
                                const receivedBs = Number(cajaCashReceivedBs) || 0;
                                const excessBs = Math.max(0, receivedBs - targetBs);
                                const changeUsdFromBs = excessBs > 0 ? excessBs / (exchangeRate > 0 ? exchangeRate : 1) : 0;
                                return (
                                  <div className="bg-emerald-50/60 border border-emerald-100 rounded-2xl p-4 space-y-3">
                                    <div className="flex items-center justify-between">
                                      <span className="text-[10px] font-black uppercase tracking-wider text-emerald-950">
                                        Calculadora de Vuelto (Efectivo Bs.)
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => setCajaCashReceivedBs(targetBs.toFixed(2))}
                                        className="px-2.5 py-0.5 bg-emerald-700 text-white rounded text-[10px] font-black cursor-pointer"
                                      >
                                        Exacto ({formatBs(targetBs)})
                                      </button>
                                    </div>

                                    <div>
                                      <label className="text-[10px] font-bold text-slate-600 uppercase block mb-1">
                                        Monto Entregado por el Cliente (Bs)
                                      </label>
                                      <NumericInput
                                        step="any"
                                        value={cajaCashReceivedBs}
                                        onChange={e => setCajaCashReceivedBs(e.target.value)}
                                        placeholder={targetBs.toFixed(2)}
                                        className="w-full bg-white border border-emerald-200 rounded-xl px-3 py-2 text-sm font-bold text-slate-900 outline-none focus:border-emerald-500 font-mono"
                                      />
                                    </div>

                                    {receivedBs > 0 && receivedBs < targetBs - 0.5 && (
                                      <div className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                                        Faltan {formatBs(targetBs - receivedBs)} ({formatPrice((targetBs - receivedBs) / (exchangeRate > 0 ? exchangeRate : 1))})
                                      </div>
                                    )}

                                    {changeUsdFromBs > 0.005 && (
                                      <div className="bg-white border border-emerald-200 rounded-xl p-3 space-y-2.5">
                                        <div className="flex items-center justify-between text-xs pb-2 border-b border-slate-100">
                                          <span className="font-extrabold text-emerald-900">Vuelto a devolver:</span>
                                          <span className="font-black text-emerald-800 font-mono">
                                            {formatBs(excessBs)} (≈ {formatPrice(changeUsdFromBs)})
                                          </span>
                                        </div>
                                        <VueltoDeliverySelector
                                          changeUSD={changeUsdFromBs}
                                          currentRateBs={exchangeRate}
                                          changeCurrency={cajaChangeCurrency}
                                          onChangeCurrency={setCajaChangeCurrency}
                                          changeMethod={cajaChangeMethod}
                                          onChangeMethod={setCajaChangeMethod}
                                          vueltoPhone={cajaVueltoPhone}
                                          onChangeVueltoPhone={setCajaVueltoPhone}
                                          vueltoBank={cajaVueltoBank}
                                          onChangeVueltoBank={setCajaVueltoBank}
                                          vueltoIdNumber={cajaVueltoIdNumber}
                                          onChangeVueltoIdNumber={setCajaVueltoIdNumber}
                                          vueltoRef={cajaVueltoRef}
                                          onChangeVueltoRef={setCajaVueltoRef}
                                          isCopEnabled={isCopEnabledInSettings}
                                          receivedMethodLabel="Bs"
                                          availableMethods={availableCajaPaymentMethods}
                                          financeAccounts={activeFinanceAccounts}
                                          selectedChangeAccountId={cajaChangeAccountId}
                                          onChangeSelectedAccountId={setCajaChangeAccountId}
                                          changePaymentMethodId={cajaChangeMethodId}
                                          onChangePaymentMethodId={(id, name) => {
                                            setCajaChangeMethodId(id);
                                            setCajaChangeMethodName(name || '');
                                          }}
                                          showAccountPicker={true}
                                          allowAbono={true}
                                          abonoClientId={cajaCrmMode === 'existing' ? cajaSelectedClientId : (cajaCrmMode === 'new' && cajaNewClientName.trim() ? 'new' : '')}
                                          abonoClientName={cajaAbonoClientName}
                                          onRequestSelectAbonoClient={() => setCajaCrmMode('existing')}
                                          businessDefaultBank={settings?.pagoMovilBanco}
                                        />
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}

                              {/* Voucher Upload Box */}
                              <div>
                                <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1.5">
                                  Comprobante / Captura de Pago (Opcional)
                                </label>
                                {cajaReceiptImage ? (
                                  <div className="relative rounded-2xl overflow-hidden border border-slate-200 bg-slate-50 p-2 flex items-center justify-between">
                                    <div className="flex items-center gap-3">
                                      <img src={cajaReceiptImage} alt="Voucher" className="w-12 h-12 object-cover rounded-xl border border-slate-200" />
                                      <span className="text-xs font-bold text-slate-700">Comprobante adjuntado</span>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => setCajaReceiptImage(null)}
                                      className="p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                                    >
                                      <X size={14} />
                                    </button>
                                  </div>
                                ) : (
                                  <label className="border-2 border-dashed border-slate-200 hover:border-indigo-400 rounded-2xl p-4 flex flex-col items-center justify-center gap-1.5 cursor-pointer bg-slate-50/50 hover:bg-indigo-50/30 transition-all text-center">
                                    <Upload size={18} className="text-slate-400" />
                                    <span className="text-xs font-bold text-slate-700">Adjuntar Foto de Comprobante / Voucher</span>
                                    <span className="text-[10px] text-slate-400">Soporta PNG, JPG o fotos tomadas con cámara</span>
                                    <input
                                      type="file"
                                      accept="image/*"
                                      className="hidden"
                                      onChange={e => {
                                        const file = e.target.files?.[0];
                                        if (file) {
                                          const reader = new FileReader();
                                          reader.onloadend = () => setCajaReceiptImage(reader.result as string);
                                          reader.readAsDataURL(file);
                                        }
                                      }}
                                    />
                                  </label>
                                )}
                              </div>
                            </div>
                          )}

                          {/* Credit CxC Banner when Crédito is selected */}
                          {cajaPaymentMethod === 'credito' && (
                            <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 space-y-1.5 text-xs text-amber-950">
                              <span className="font-black uppercase tracking-wider block">
                                📋 Crédito / Cuenta por Cobrar (CxC)
                              </span>
                              <p className="text-[11px] font-medium text-amber-900">
                                El monto total (<strong>{formatPrice(cajaPayingTotalUSD)}</strong>) se cargará a la deuda del cliente en el módulo de <strong>Cuentas por Cobrar (CxC)</strong> y CRM. Selecciona un cliente o registra uno nuevo abajo (Nombre, Teléfono y Cédula obligatorios).
                              </p>
                            </div>
                          )}

                          {/* 3. CRM Client Control Box */}
                          <div className="bg-white rounded-2xl p-5 border border-slate-200/90 shadow-xs space-y-3">
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-black uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                                <User size={13} /> Control de Cliente (CRM)
                              </span>
                              <span className={`text-[10px] font-bold uppercase ${cajaPaymentMethod === 'credito' ? 'text-rose-600' : 'text-slate-400'}`}>
                                {cajaPaymentMethod === 'credito' ? '(Obligatorio)' : '(Opcional)'}
                              </span>
                            </div>

                            {/* 3 Pills */}
                            <div className="grid grid-cols-3 gap-2">
                              {[
                                { id: 'none', label: 'Sin Registro' },
                                { id: 'existing', label: 'Elegir CRM' },
                                { id: 'new', label: 'Nuevo Cliente' }
                              ]
                                .filter(m => !(cajaPaymentMethod === 'credito' && m.id === 'none'))
                                .map(mode => (
                                <button
                                  key={mode.id}
                                  type="button"
                                  onClick={() => {
                                    setCajaCrmMode(mode.id as any);
                                    if (mode.id !== 'existing') {
                                      setCajaUseClientAbono(false);
                                      setCajaAppliedAbonoInput('');
                                    }
                                  }}
                                  className={`py-2 px-2 text-center rounded-xl text-xs font-bold transition-all cursor-pointer ${
                                    cajaCrmMode === mode.id
                                      ? 'bg-[#0B1523] text-white shadow-xs'
                                      : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                                  }`}
                                >
                                  {mode.label}
                                </button>
                              ))}
                            </div>

                            {cajaCrmMode === 'existing' && (
                              <div className="space-y-2.5 pt-1">
                                <div>
                                  <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Seleccionar Cliente Registrado</label>
                                  <select
                                    value={cajaSelectedClientId}
                                    onChange={e => {
                                      setCajaSelectedClientId(e.target.value);
                                      setCajaUseClientAbono(false);
                                      setCajaAppliedAbonoInput('');
                                    }}
                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-indigo-600 focus:bg-white cursor-pointer"
                                  >
                                    <option value="">-- Buscar / Seleccionar cliente --</option>
                                    {clientsList.map(c => (
                                      <option key={c.id} value={c.id}>
                                        {c.name || c.nombre} {c.phone ? `(${c.phone})` : ''} {c.cedula ? `- ${c.cedula}` : ''}{(c.creditBalance || 0) > 0 ? ` · Saldo a Favor: ${formatPrice(c.creditBalance)}` : ''}
                                      </option>
                                    ))}
                                  </select>
                                </div>

                                {selectedCrmClientObj && availCajaAbono > 0 && cajaPaymentMethod !== 'credito' && (
                                  <div className="bg-emerald-50/80 border border-emerald-200 rounded-xl p-3 space-y-2">
                                    <div className="flex items-center justify-between gap-2">
                                      <div>
                                        <span className="text-[11px] font-black text-emerald-950 block">
                                          💰 Saldo a Favor Disponible: {formatPrice(availCajaAbono)}
                                        </span>
                                        <span className="text-[10px] text-emerald-800 font-semibold">
                                          Aplica este saldo para cubrir total o parcialmente la cuenta.
                                        </span>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const next = !cajaUseClientAbono;
                                          setCajaUseClientAbono(next);
                                          if (next) {
                                            setCajaAppliedAbonoInput(Math.min(availCajaAbono, cajaPayingTotalUSD).toFixed(2));
                                          } else {
                                            setCajaAppliedAbonoInput('');
                                          }
                                        }}
                                        className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase cursor-pointer shrink-0 border ${
                                          cajaUseClientAbono
                                            ? 'bg-emerald-700 text-white border-emerald-700'
                                            : 'bg-white text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                                        }`}
                                      >
                                        {cajaUseClientAbono ? '✓ Aplicando' : 'Aplicar Saldo'}
                                      </button>
                                    </div>

                                    {cajaUseClientAbono && (
                                      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-emerald-200/80 items-center">
                                        <div>
                                          <label className="text-[9px] font-black uppercase text-emerald-900 block mb-0.5">
                                            Monto a descontar ({currencySymbol})
                                          </label>
                                          <NumericInput
                                            min="0"
                                            max={Math.min(availCajaAbono, cajaPayingTotalUSD)}
                                            step="0.01"
                                            value={cajaAppliedAbonoInput}
                                            onChange={(e) => setCajaAppliedAbonoInput(e.target.value)}
                                            className="w-full bg-white border border-emerald-300 rounded-lg px-2.5 py-1.5 text-xs font-mono font-black text-slate-900 outline-none"
                                          />
                                        </div>
                                        <div className="text-right">
                                          <span className="text-[9px] font-black uppercase text-emerald-800 block">Restante a Cobrar</span>
                                          <span className="text-sm font-black font-mono text-slate-900">{formatPrice(dueAfterCajaAbono)}</span>
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}

                            {cajaCrmMode === 'new' && (
                              <div className="space-y-2.5 pt-1">
                                <div>
                                  <label className="text-[10px] font-bold text-slate-500 uppercase block mb-0.5">Nombre Completo *</label>
                                  <input
                                    type="text"
                                    value={cajaNewClientName}
                                    onChange={e => setCajaNewClientName(e.target.value)}
                                    placeholder="Ej. Juan Pérez"
                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-indigo-600 focus:bg-white"
                                  />
                                </div>
                                <div className="grid grid-cols-2 gap-2">
                                  <div>
                                    <label className="text-[10px] font-bold text-slate-500 uppercase block mb-0.5">Teléfono / WhatsApp</label>
                                    <input
                                      type="tel"
                                      value={cajaNewClientPhone}
                                      onChange={e => setCajaNewClientPhone(e.target.value)}
                                      placeholder="04141234567"
                                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-indigo-600 focus:bg-white"
                                    />
                                  </div>
                                  <div>
                                    <label className="text-[10px] font-bold text-slate-500 uppercase block mb-0.5">Cédula / RIF</label>
                                    <input
                                      type="text"
                                      value={cajaNewClientCedula}
                                      onChange={e => setCajaNewClientCedula(e.target.value)}
                                      placeholder="V-12345678"
                                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-indigo-600 focus:bg-white"
                                    />
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>

                          {/* Confirm Button */}
                          <button
                            type="button"
                            onClick={handleConfirmCajaPayment}
                            disabled={isSubmittingCajaPayment}
                            className="w-full bg-[#0B1523] hover:bg-emerald-600 text-white py-4 px-6 rounded-2xl font-black text-sm uppercase tracking-wider flex items-center justify-center gap-2 transition-all shadow-xl shadow-slate-950/20 cursor-pointer disabled:opacity-50"
                          >
                            {isSubmittingCajaPayment ? (
                              <>
                                <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                                <span>Procesando y Sincronizando...</span>
                              </>
                            ) : (
                              <>
                                <CheckCircle2 size={18} className="text-emerald-400" />
                                <span>
                                  {isFullCajaAbono
                                    ? `Confirmar con Saldo a Favor (${formatPrice(cajaPayingTotalUSD)})`
                                    : cajaPaymentMethod === 'credito'
                                      ? `Confirmar Crédito CxC (${formatPrice(cajaPayingTotalUSD)})`
                                      : cajaPaymentMethod === 'mixto'
                                        ? (() => {
                                            const mxIgtf = cajaIncludeIgtf && (settings as any)?.igtfEnabled !== false
                                              ? Number(cajaMixedPayments.reduce((s, l) => {
                                                  const lm = availableCajaPaymentMethods.find((m: any) => m.id === l.method);
                                                  return s + (isIgtfEligibleMethod(l.method, lm?.currency, lm) ? (Math.max(0, Number(l.amountUSD) || 0) * 0.03) : 0);
                                                }, 0).toFixed(2))
                                              : 0;
                                            return `Confirmar Pago Mixto (${formatPrice(cajaPayingTotalUSD + mxIgtf)})`;
                                          })()
                                        : appliedCajaAbono > 0
                                          ? `Confirmar Pago (Cobrar ${formatPrice(dueAfterCajaAbono + (isIgtfEligibleMethod(cajaPaymentMethod, cajaPaymentCurrency, selectedCajaMethodObj) && cajaIncludeIgtf && (settings as any)?.igtfEnabled !== false ? Number((dueAfterCajaAbono * 0.03).toFixed(2)) : 0))})`
                                          : `Confirmar Pago (${formatPrice(cajaPayingTotalUSD + (isIgtfEligibleMethod(cajaPaymentMethod, cajaPaymentCurrency, selectedCajaMethodObj) && cajaIncludeIgtf && (settings as any)?.igtfEnabled !== false ? Number((cajaPayingTotalUSD * 0.03).toFixed(2)) : 0))})`}
                                </span>
                              </>
                            )}
                          </button>
                        </>
                      );
                    })()}
                  </div>
                </div>
              </div>
        </motion.div>
      )}

      {/* TRANSFER / MERGE TABLE INLINE VIEW */}
      {transferSession && !viewingReceiptImage && !viewingTicketData && !isLoadingTicket && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-5 max-w-2xl mx-auto w-full"
        >
          <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setTransferSession(null)}
                disabled={isTransferring}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold transition-colors cursor-pointer"
              >
                <ArrowLeft size={14} /> Volver a Caja
              </button>
              <div>
                <h3 className="text-base sm:text-lg font-black text-slate-900">
                  Mover o Unir Mesa ({formatTableLabel(transferSession.tableNumber || transferSession.tableId)})
                </h3>
                <p className="text-xs text-slate-500">
                  Cliente: {transferSession.customerName || transferSession.accounts?.[0]?.name || 'Comensal'} · Total: {formatPrice(Number(transferSession.totalAmount || 0))}
                </p>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 space-y-5">
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  setTransferActionType('move');
                  setTargetTableId('');
                }}
                className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                  transferActionType === 'move'
                    ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <span className="font-black text-xs block">🔄 Mover a Mesa Libre</span>
                <span className={`text-[10px] block mt-0.5 ${transferActionType === 'move' ? 'text-slate-300' : 'text-slate-500'}`}>
                  Cambia la comanda completa a otra mesa disponible.
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTransferActionType('merge');
                  setTargetTableId('');
                }}
                className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                  transferActionType === 'merge'
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <span className="font-black text-xs block">🤝 Unir con Mesa Ocupada</span>
                <span className={`text-[10px] block mt-0.5 ${transferActionType === 'merge' ? 'text-indigo-100' : 'text-slate-500'}`}>
                  Fusiona pedidos y saldos dentro de otra mesa abierta.
                </span>
              </button>
            </div>

            {(() => {
              const occupiedTableIds = new Set(
                activeSessions
                  .filter(s => s.id !== transferSession.id && !isDeliverySession(s))
                  .map(s => s.tableId)
              );
              const candidateTables = tables.filter(t => {
                if (t.id === transferSession.tableId) return false;
                const isOccupied = occupiedTableIds.has(t.id);
                return transferActionType === 'move' ? !isOccupied : isOccupied;
              });

              return (
                <div className="space-y-3">
                  <label className="text-xs font-black uppercase tracking-wider text-slate-500 block">
                    {transferActionType === 'move' ? 'Seleccionar Mesa Destino (Libre)' : 'Seleccionar Mesa Ocupada para Fusionar'}
                  </label>
                  {candidateTables.length === 0 ? (
                    <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-800">
                      {transferActionType === 'move'
                        ? 'No hay otras mesas libres en este momento.'
                        : 'No hay otras mesas abiertas en sala para fusionar.'}
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                      {candidateTables.map(t => {
                        const targetSess = activeSessions.find(s => s.id !== transferSession.id && s.tableId === t.id);
                        const isSelected = targetTableId === t.id;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => setTargetTableId(t.id)}
                            className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-indigo-50 border-indigo-600 ring-2 ring-indigo-500/20 text-indigo-950'
                                : 'bg-slate-50 border-slate-200 hover:bg-slate-100 text-slate-800'
                            }`}
                          >
                            <span className="font-black text-sm block">{formatTableLabel(t.number)}</span>
                            <span className="text-[10px] font-semibold text-slate-500 block truncate">
                              {targetSess
                                ? `${targetSess.customerName || 'Ocupada'} (${formatPrice(Number(targetSess.totalAmount || 0))})`
                                : `Libre · Cap. ${t.capacity}`}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="flex gap-3 pt-3 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => setTransferSession(null)}
                      disabled={isTransferring}
                      className="flex-1 py-3 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={handleExecuteTableTransfer}
                      disabled={!targetTableId || isTransferring}
                      className="flex-1 py-3 px-4 btn-brand rounded-xl font-black text-xs cursor-pointer disabled:opacity-40"
                    >
                      {isTransferring
                        ? 'Transfiriendo...'
                        : transferActionType === 'move'
                          ? 'Confirmar Cambio de Mesa'
                          : 'Confirmar Fusión de Mesas'}
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        </motion.div>
      )}

      {/* OPEN SHIFT INLINE VIEW */}
      {isOpeningShiftModalOpen && !viewingReceiptImage && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-3xl mx-auto flex flex-col space-y-5"
        >
          <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden flex flex-col">
              <div className="p-6 bg-slate-900 text-white flex items-center gap-4">
                <button 
                  onClick={() => setIsOpeningShiftModalOpen(false)} 
                  className="px-3.5 py-2 bg-white/10 hover:bg-white/20 text-white rounded-xl font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                >
                  <ArrowLeft size={16} />
                  <span>Atrás</span>
                </button>
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-amber-500 rounded-xl flex items-center justify-center text-slate-950 shrink-0">
                    <Key size={20} />
                  </div>
                  <div>
                    <h3 className="font-black text-lg">Apertura de Turno de Caja</h3>
                    <p className="text-xs text-slate-400">Inicia un nuevo turno para controlar cobros y arqueos</p>
                  </div>
                </div>
              </div>

              <div className="p-6 space-y-4 flex-1 overflow-y-auto min-h-0">
                <div>
                  <label className="text-xs font-bold text-slate-700 uppercase block mb-1">Nombre / Identificador del Turno</label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-2">
                    {['Turno Mañana', 'Turno Tarde', 'Turno Noche', 'Turno 24 Horas'].map(preset => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setOpeningShiftName(preset)}
                        className={`px-3 py-2 rounded-xl text-xs font-bold transition-all border ${
                          openingShiftName === preset ? 'bg-black text-white border-black' : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={openingShiftName}
                    onChange={e => setOpeningShiftName(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm font-bold text-slate-900"
                    placeholder="Ej. Turno Especial Fin de Semana"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 uppercase block mb-1">Cajero(a) Responsable</label>
                  <input
                    type="text"
                    value={openingCashierName}
                    onChange={e => setOpeningCashierName(e.target.value)}
                    placeholder={currentUser?.name || localStorage.getItem('demo_user_name') || 'Nombre del cajero'}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm font-bold text-slate-900"
                  />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="text-xs font-bold text-slate-700 uppercase block mb-1">Fondo Inicial ({currencySymbol} {activeCurrency})</label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-slate-400">{currencySymbol}</span>
                      <NumericInput
                        step="0.01"
                        value={openingInitialCashUSD}
                        onChange={e => setOpeningInitialCashUSD(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 pl-7 text-sm font-bold text-slate-900"
                        placeholder="50.00"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-700 uppercase block mb-1">Fondo Inicial (Bs.)</label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-slate-400 text-xs">Bs</span>
                      <NumericInput
                        step="0.01"
                        value={openingInitialCashBs}
                        onChange={e => setOpeningInitialCashBs(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 pl-9 text-sm font-bold text-slate-900"
                        placeholder="0.00"
                      />
                    </div>
                  </div>
                  {isCopEnabledInSettings && (
                    <div>
                      <label className="text-xs font-bold text-slate-700 uppercase block mb-1">Fondo Inicial (COP)</label>
                      <div className="relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-amber-600 text-[10px]">COP</span>
                        <NumericInput
                          step="100"
                          value={openingInitialCashCOP}
                          onChange={e => setOpeningInitialCashCOP(e.target.value)}
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 pl-11 text-sm font-bold text-slate-900"
                          placeholder="0"
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 uppercase block mb-1">Observaciones / Notas (Opcional)</label>
                  <textarea
                    value={openingNotes}
                    onChange={e => setOpeningNotes(e.target.value)}
                    rows={2}
                    placeholder="Ej. Recibido billetes de $5 y $10 para cambio"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs font-medium text-slate-900"
                  />
                </div>
              </div>

              <div className="p-4 pb-6 sm:p-6 bg-slate-50 border-t border-slate-100 flex gap-3 shrink-0 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
                <button
                  onClick={() => setIsOpeningShiftModalOpen(false)}
                  className="flex-1 py-3 px-4 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl font-bold text-xs uppercase tracking-wider"
                >
                  Cancelar
                </button>
                <button
                  onClick={handleOpenShift}
                  className="flex-1 py-3 px-4 bg-black hover:bg-emerald-600 text-white rounded-xl font-bold text-xs uppercase tracking-wider shadow-lg transition-all"
                >
                  Confirmar Apertura
                </button>
              </div>
          </div>
        </motion.div>
      )}

      {/* ADVANCED CASH & FINANCE MOVEMENT INLINE VIEW */}
      {isCashMovementModalOpen && !viewingReceiptImage && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-5 max-w-2xl mx-auto w-full"
        >
          <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setIsCashMovementModalOpen(false)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold transition-colors cursor-pointer"
              >
                <ArrowLeft size={14} /> Volver a Caja
              </button>
              <div className="flex items-center gap-3">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center text-white ${movementType === 'in' ? 'bg-emerald-500' : 'bg-rose-500'}`}>
                  {movementType === 'in' ? <PlusCircle size={20} /> : <MinusCircle size={20} />}
                </div>
                <div>
                  <h3 className="font-black text-base text-slate-900">Registrar Movimiento Financiero</h3>
                  <p className="text-xs text-slate-400">Sincronización instantánea con Caja Turno y Finanzas</p>
                </div>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden flex flex-col">
            <div className="p-5 sm:p-6 space-y-4">
                {/* Type toggle */}
                <div className="grid grid-cols-2 gap-2 p-1.5 bg-slate-100 rounded-2xl">
                  <button
                    type="button"
                    onClick={() => {
                      setMovementType('out');
                      setMovementCategory('Insumos');
                    }}
                    className={`py-2.5 rounded-xl font-extrabold text-xs uppercase tracking-wider transition-all cursor-pointer ${
                      movementType === 'out' ? 'bg-rose-600 text-white shadow-md' : 'text-slate-600 hover:text-black'
                    }`}
                  >
                    🔴 Egreso / Retiro / Gasto
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMovementType('in');
                      setMovementCategory('Otros Ingresos');
                    }}
                    className={`py-2.5 rounded-xl font-extrabold text-xs uppercase tracking-wider transition-all cursor-pointer ${
                      movementType === 'in' ? 'bg-emerald-600 text-white shadow-md' : 'text-slate-600 hover:text-black'
                    }`}
                  >
                    🟢 Ingreso / Inyección
                  </button>
                </div>

                {/* Amounts Dual */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[10px] font-black uppercase text-slate-500 block mb-1">Monto en {activeCurrency} ({currencySymbol}) *</label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-slate-400 text-xs">{currencySymbol}</span>
                      <NumericInput
                        step="0.01"
                        value={movementAmountUSD}
                        onChange={e => {
                          const val = e.target.value;
                          setMovementAmountUSD(val);
                          const num = Number(val);
                          if (num > 0) setMovementAmountBs((num * exchangeRate).toFixed(2));
                          else setMovementAmountBs('');
                        }}
                        placeholder="0.00"
                        className="w-full pl-8 pr-3 bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs font-bold text-slate-900 focus:border-black outline-none font-mono"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-[10px] font-black uppercase text-slate-500 block mb-1">Monto en Bs. (VES)</label>
                    <NumericInput
                      step="0.01"
                      value={movementAmountBs}
                      onChange={e => {
                        const val = e.target.value;
                        setMovementAmountBs(val);
                        const num = Number(val);
                        if (num > 0) setMovementAmountUSD((num / exchangeRate).toFixed(2));
                        else setMovementAmountUSD('');
                      }}
                      placeholder="0.00"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs font-bold text-slate-900 focus:border-black outline-none font-mono"
                    />
                  </div>
                </div>

                {/* Category selection */}
                <div>
                  <label className="text-[10px] font-black uppercase text-slate-500 block mb-1">Categoría Contable</label>
                  <select
                    value={movementCategory}
                    onChange={e => setMovementCategory(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs font-bold text-slate-800 focus:border-black outline-none cursor-pointer"
                  >
                    {movementType === 'out' ? (
                      <>
                        <option value="Insumos">Insumos e Ingredientes (Compra de Alimentos/Bebidas)</option>
                        <option value="Servicios">Servicios Públicos (Luz, Agua, Gas, Internet)</option>
                        <option value="Nómina">Nómina, Salarios y Propinas de Personal</option>
                        <option value="Alquiler">Alquiler de Local / Establecimiento</option>
                        <option value="Marketing">Marketing y Publicidad</option>
                        <option value="Impuestos">Impuestos / SENIAT / Tasa Municipal</option>
                        <option value="Mantenimiento">Mantenimiento y Reparación de Equipos</option>
                        <option value="Otros Egresos">Otros Egresos Administrativos / Caja Chica</option>
                      </>
                    ) : (
                      <>
                        <option value="Otros Ingresos">Ingreso Vario / Inyección de Caja</option>
                        <option value="Cobro de Crédito">Cobro de Crédito / Abonar Deuda de Cliente</option>
                        <option value="Aporte de Capital">Aporte de Capital de Socios</option>
                        <option value="Eventos Especiales">Ingresos por Evento Especial / Alquiler</option>
                      </>
                    )}
                  </select>
                </div>

                {/* Conditional CRM Debt Client Selector */}
                {movementType === 'in' && movementCategory === 'Cobro de Crédito' && (
                  <div>
                    <label className="text-[10px] font-black uppercase text-slate-500 block mb-1">Cliente de Crédito (CRM) *</label>
                    <select
                      value={movementSelectedClientId}
                      onChange={e => {
                        const cid = e.target.value;
                        setMovementSelectedClientId(cid);
                        const client = clientsList.find(c => c.id === cid);
                        if (client) {
                          setMovementReason(`Cobro de crédito de ${client.name} (CI: ${client.cedula || 'N/A'})`);
                          setMovementAmountUSD(String(client.debt || 0));
                          setMovementAmountBs(((client.debt || 0) * exchangeRate).toFixed(2));
                        }
                      }}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs font-bold text-slate-800 focus:border-black outline-none cursor-pointer"
                    >
                      <option value="">-- Seleccionar cliente con deuda --</option>
                      {clientsList.map(c => (
                        <option key={c.id} value={c.id}>
                          👤 {c.name} {c.cedula ? `(CI: ${c.cedula})` : ''} - Deuda: ${c.debt || 0} USD
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Description Reason */}
                <div>
                  <label className="text-[10px] font-black uppercase text-slate-500 block mb-1">Descripción / Concepto / Proveedor *</label>
                  <input
                    type="text"
                    value={movementReason}
                    onChange={e => setMovementReason(e.target.value)}
                    placeholder="Ej. Compra de hielo e insumos urgentes a Distribuidora Los Andes"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs font-bold text-slate-900 focus:border-black outline-none"
                  />
                </div>

                {/* Payment Method & Registered Treasury Account */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[10px] font-black uppercase text-slate-500 block mb-1">Vía de Pago / Medio</label>
                    <select
                      value={movementPaymentMethod}
                      onChange={e => {
                        setMovementPaymentMethod(e.target.value);
                        setMovementFinanceAccountId('');
                      }}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs font-bold text-slate-800 focus:border-black outline-none cursor-pointer"
                    >
                      {availableCajaPaymentMethods
                        .filter((m: any) => m.id !== 'credito')
                        .map((m: any) => (
                          <option key={m.id} value={m.id}>
                            {m.icon ? `${m.icon} ` : ''}{m.name}
                          </option>
                        ))}
                    </select>
                  </div>

                  {activeFinanceAccounts.length > 0 && (
                    <div>
                      <label className="text-[10px] font-black uppercase text-slate-500 block mb-1">Banco / Caja Tesorería</label>
                      <select
                        value={movementFinanceAccountId}
                        onChange={e => setMovementFinanceAccountId(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs font-bold text-slate-800 focus:border-black outline-none cursor-pointer"
                      >
                        <option value="">
                          Automática ({findAccountsForMethod(activeFinanceAccounts, movementPaymentMethod)[0]?.name || activeFinanceAccounts[0]?.name || 'Sin asignar'})
                        </option>
                        {activeFinanceAccounts.map(acc => (
                          <option key={acc.id} value={acc.id}>
                            {acc.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                {/* Fiscal Toggle & Details */}
                <div className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-2xl space-y-3">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={movementIsFiscal}
                      onChange={e => setMovementIsFiscal(e.target.checked)}
                      className="w-4 h-4 rounded text-black border-slate-300"
                    />
                    <span className="text-xs font-bold text-slate-800 select-none">🧾 Movimiento respalda Factura Fiscal (SENIAT)</span>
                  </label>

                  {movementIsFiscal && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      className="space-y-3 pt-2 border-t border-slate-200 overflow-hidden"
                    >
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="text-[9px] font-black uppercase text-slate-400 block mb-0.5">Nro. Factura / Control</label>
                          <input
                            type="text"
                            value={movementFiscalInvoice}
                            onChange={e => setMovementFiscalInvoice(e.target.value)}
                            placeholder="F-00123"
                            className="w-full p-2 bg-white border border-slate-200 rounded-lg text-xs font-bold font-mono text-slate-900 focus:border-black outline-none"
                          />
                        </div>
                        <div>
                          <label className="text-[9px] font-black uppercase text-slate-400 block mb-0.5">Alícuota IVA (%)</label>
                          <select
                            value={movementTaxRate}
                            onChange={e => setMovementTaxRate(Number(e.target.value))}
                            className="w-full p-2 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-800 focus:border-black outline-none cursor-pointer"
                          >
                            <option value="16">16% (General)</option>
                            <option value="8">8% (Reducido)</option>
                            <option value="0">Exento (0%)</option>
                          </select>
                        </div>
                      </div>

                      {movementType === 'out' && (
                        <div>
                          <label className="text-[9px] font-black uppercase text-slate-400 block mb-0.5">Retención ISLR / IVA (%)</label>
                          <select
                            value={movementWithholdingRate}
                            onChange={e => setMovementWithholdingRate(Number(e.target.value))}
                            className="w-full p-2 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-800 focus:border-black outline-none cursor-pointer"
                          >
                            <option value="0">Sin retención (0%)</option>
                            <option value="1">1% (Servicios Generales)</option>
                            <option value="2">2% (Honorarios Profesionales)</option>
                            <option value="3">3% (Arrendamiento)</option>
                          </select>
                        </div>
                      )}
                    </motion.div>
                  )}
                </div>
              </div>

              <div className="p-5 bg-slate-50 border-t border-slate-100 flex gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsCashMovementModalOpen(false)}
                  className="flex-1 py-3 px-4 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl font-bold text-xs uppercase tracking-wider cursor-pointer transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleSaveCashMovement}
                  disabled={isSubmittingMovement}
                  className={`flex-1 py-3 px-4 text-white rounded-xl font-black text-xs uppercase tracking-wider shadow-lg transition-all cursor-pointer ${
                    movementType === 'in' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-rose-600 hover:bg-rose-700'
                  }`}
                >
                  {isSubmittingMovement ? 'Procesando...' : 'Guardar y Sincronizar'}
                </button>
              </div>
          </div>
        </motion.div>
      )}

      {/* CLOSE SHIFT & ARQUEO INLINE VIEW */}
      {isClosingShiftModalOpen && activeShift && !viewingReceiptImage && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-4xl mx-auto flex flex-col space-y-5"
        >
          <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden flex flex-col">
              <div className="p-6 bg-slate-900 text-white flex items-center gap-4 shrink-0">
                <button 
                  onClick={() => setIsClosingShiftModalOpen(false)} 
                  className="px-3.5 py-2 bg-white/10 hover:bg-white/20 text-white rounded-xl font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                >
                  <ArrowLeft size={16} />
                  <span>Atrás</span>
                </button>
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-emerald-500 rounded-xl flex items-center justify-center text-slate-950 shrink-0">
                    <Lock size={20} />
                  </div>
                  <div>
                    <h3 className="font-black text-lg">Cierre de Turno y Arqueo de Caja</h3>
                    <p className="text-xs text-slate-400">Cuadre de efectivo real vs esperado del turno</p>
                  </div>
                </div>
              </div>

              <div className="p-5 sm:p-6 space-y-6">
                {/* Blocking banner if open unclosed accounts exist */}
                {openUnclosedSessions.length > 0 && (
                  <div className="bg-rose-50 border-2 border-rose-300 rounded-2xl p-5 space-y-3 shadow-xs">
                    <div className="flex items-center gap-2.5 text-rose-700 font-black text-sm">
                      <AlertTriangle size={20} className="shrink-0 text-rose-600 animate-bounce" />
                      <span>⛔ CIERRE DE CAJA BLOQUEADO ({openUnclosedSessions.length} Cuentas / Pedidos Abiertos)</span>
                    </div>
                    <p className="text-xs text-rose-800 leading-relaxed font-medium">
                      No es posible realizar el Cierre y Arqueo de Caja porque aún existen cuentas abiertas o con cobro pendiente. Por favor procesa o liquida el pago de estas cuentas antes de cerrar el turno.
                    </p>

                    <div className="bg-white rounded-xl p-3 border border-rose-200 space-y-2 max-h-48 overflow-y-auto">
                      <span className="text-[10px] font-black uppercase tracking-wider text-rose-500 block">Listado de Cuentas Pendientes:</span>
                      {openUnclosedSessions.map(s => {
                        const isDelivery = isDeliverySession(s);
                        const matchedTable = tables.find(t => t.id === s.tableId || String(t.number) === String(s.tableNumber) || String(t.number) === String(s.tableId));
                        const label = isDelivery 
                          ? `🛵 Delivery/Pickup: ${s.customerName || 'Cliente'} (#${s.orderNumber || s.id.slice(-4).toUpperCase()})`
                          : `🪑 ${matchedTable ? formatTableLabel(matchedTable.number) : s.tableName ? formatTableLabel(s.tableName) : formatTableLabel(s.tableNumber || s.tableId)}`;
                        const totalUSD = s.totalAmount || s.pendingPayment?.totalUSD || 0;

                        return (
                          <div key={s.id} className="flex justify-between items-center text-xs p-2.5 bg-rose-50/50 rounded-xl border border-rose-100/80">
                            <div className="flex flex-col">
                              <span className="font-extrabold text-slate-900">{label}</span>
                              <span className="text-[10px] text-slate-500 font-medium">
                                {s.paymentStatus === 'pending_validation' ? '🟡 Pago Por Validar' : '🔴 Sin Cobrar / Mesa Abierta'}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="font-black text-rose-700 font-mono">{formatPrice(totalUSD)}</span>
                              <button
                                type="button"
                                onClick={() => {
                                  setIsClosingShiftModalOpen(false);
                                  if (isDelivery) {
                                    setActiveTab('delivery_pickup');
                                  } else {
                                    setActiveTab('tables');
                                  }
                                }}
                                className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[10px] font-bold cursor-pointer transition-colors"
                              >
                                Ir a Cuenta ➔
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* System calculated expected totals */}
                <div className="bg-slate-50 p-5 rounded-2xl border border-slate-200/80 space-y-3">
                  <h4 className="text-xs font-black uppercase tracking-widest text-slate-500 flex items-center justify-between">
                    <span>📊 Resumen Consolidado del Sistema</span>
                    <span className="text-[10px] bg-slate-200 text-slate-700 font-bold px-2 py-0.5 rounded-full">
                      {shiftCompletedSessions.length} pedidos cobrados
                    </span>
                  </h4>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                    <div className="bg-white p-3 rounded-xl border border-slate-100">
                      <span className="text-[10px] text-slate-400 font-bold uppercase block">Efectivo {activeCurrency}</span>
                      <span className="font-black text-slate-900">{formatPrice(shiftCashUSD)}</span>
                    </div>
                    <div className="bg-white p-3 rounded-xl border border-slate-100">
                      <span className="text-[10px] text-slate-400 font-bold uppercase block">Efectivo Bs</span>
                      <span className="font-black text-slate-900">{formatBs(shiftCashBs)}</span>
                    </div>
                    <div className="bg-white p-3 rounded-xl border border-slate-100">
                      <span className="text-[10px] text-slate-400 font-bold uppercase block">Pago Móvil</span>
                      <span className="font-black text-slate-900">{formatPrice(shiftPagoMovilUSD)}</span>
                    </div>
                    <div className="bg-white p-3 rounded-xl border border-slate-100">
                      <span className="text-[10px] text-slate-400 font-bold uppercase block">Zelle</span>
                      <span className="font-black text-slate-900">{formatPrice(shiftZelleUSD)}</span>
                    </div>
                    <div className="bg-white p-3 rounded-xl border border-slate-100">
                      <span className="text-[10px] text-slate-400 font-bold uppercase block">Punto de Venta</span>
                      <span className="font-black text-slate-900">{formatPrice(shiftTarjetaUSD)}</span>
                    </div>
                    <div className="bg-white p-3 rounded-xl border border-slate-100">
                      <span className="text-[10px] text-slate-400 font-bold uppercase block">Crédito</span>
                      <span className="font-black text-amber-700">{formatPrice(shiftCreditoUSD)}</span>
                    </div>
                    {(isCopEnabledInSettings || shiftCopUSD > 0) && (
                      <div className="bg-amber-50 p-3 rounded-xl border border-amber-200">
                        <span className="text-[10px] text-amber-800 font-bold uppercase block">🇨🇴 Pesos (COP)</span>
                        <span className="font-black text-amber-950 block">{formatCOP(shiftCopAmount)}</span>
                        <span className="text-[10px] font-bold text-amber-700">≈ {formatPrice(shiftCopUSD)}</span>
                      </div>
                    )}
                  </div>

                  <div className="pt-2 border-t border-slate-200 grid grid-cols-2 sm:grid-cols-3 gap-3 font-mono">
                    <div>
                      <span className="text-[10px] text-slate-500 uppercase font-bold block">Esperado en Caja ({currencySymbol} {activeCurrency})</span>
                      <span className="text-lg font-black text-slate-900">{formatPrice(expectedShiftCashUSD)}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500 uppercase font-bold block">Esperado en Caja (Bs.)</span>
                      <span className="text-lg font-black text-rose-600">{formatBs(expectedShiftCashBs)}</span>
                    </div>
                    {(isCopEnabledInSettings || expectedShiftCashCOP > 0) && (
                      <div>
                        <span className="text-[10px] text-amber-700 uppercase font-bold block">Esperado en Caja (COP)</span>
                        <span className="text-lg font-black text-amber-900">{formatCOP(expectedShiftCashCOP)}</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* PHYSICAL CASH COUNT INPUTS */}
                <div className="space-y-3">
                  <h4 className="text-xs font-black uppercase tracking-widest text-slate-700 flex items-center gap-1.5">
                    <Calculator size={16} className="text-emerald-600" />
                    <span>Conteo Físico Real (Arqueo de Efectivo en Gaveta)</span>
                  </h4>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="text-xs font-bold text-slate-700 uppercase block mb-1">Efectivo Contado ({currencySymbol} {activeCurrency}) *</label>
                      <div className="relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-slate-400">{currencySymbol}</span>
                        <NumericInput
                          step="0.01"
                          value={closingCountedCashUSD}
                          onChange={e => setClosingCountedCashUSD(e.target.value)}
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 pl-7 text-base font-black text-slate-900"
                          placeholder="0.00"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="text-xs font-bold text-slate-700 uppercase block mb-1">Efectivo Contado (Bs.)</label>
                      <div className="relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-slate-400 text-xs">Bs</span>
                        <NumericInput
                          step="0.01"
                          value={closingCountedCashBs}
                          onChange={e => setClosingCountedCashBs(e.target.value)}
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 pl-9 text-base font-black text-slate-900"
                          placeholder="0.00"
                        />
                      </div>
                    </div>
                    {(isCopEnabledInSettings || expectedShiftCashCOP > 0) && (
                      <div>
                        <label className="text-xs font-bold text-slate-700 uppercase block mb-1">Efectivo Contado (COP)</label>
                        <div className="relative">
                          <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-amber-600 text-[10px]">COP</span>
                          <NumericInput
                            step="100"
                            value={closingCountedCashCOP}
                            onChange={e => setClosingCountedCashCOP(e.target.value)}
                            className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 pl-11 text-base font-black text-slate-900"
                            placeholder="0"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* REALTIME DIFFERENCE STATUS */}
                {(() => {
                  const countedUSD = Number(closingCountedCashUSD) || 0;
                  const diffUSD = countedUSD - expectedShiftCashUSD;
                  const isExact = Math.abs(diffUSD) < 0.01;
                  const isSurplus = diffUSD > 0.01;
                  return (
                    <div className={`p-4 rounded-2xl border flex items-center justify-between ${
                      isExact ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : isSurplus ? 'bg-blue-50 border-blue-200 text-blue-900' : 'bg-rose-50 border-rose-200 text-rose-900'
                    }`}>
                      <div>
                        <span className="text-[10px] uppercase font-black tracking-wider block">Resultado del Arqueo ({currencySymbol} {activeCurrency})</span>
                        <span className="font-black text-lg">
                          {isExact ? '✨ Caja Cuadrada Exacta' : isSurplus ? `🟢 Sobrante de Caja: +${formatPrice(diffUSD)}` : `🔴 Faltante de Caja: -${formatPrice(Math.abs(diffUSD))}`}
                        </span>
                      </div>
                      <div className="text-right font-mono font-bold text-sm">
                        Diferencia: {diffUSD >= 0 ? '+' : '-'}{formatPrice(Math.abs(diffUSD))}
                      </div>
                    </div>
                  );
                })()}

                <div>
                  <label className="text-xs font-bold text-slate-700 uppercase block mb-1">Observaciones de Cierre (Opcional)</label>
                  <textarea
                    value={closingNotes}
                    onChange={e => setClosingNotes(e.target.value)}
                    rows={2}
                    placeholder="Ej. Faltante aclarado con gerencia o billete deteriorado reemplazado"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs font-medium text-slate-900"
                  />
                </div>
              </div>

              <div className="p-4 pb-6 sm:p-6 bg-slate-50 border-t border-slate-100 flex gap-3 shrink-0 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
                <button
                  type="button"
                  onClick={() => setIsClosingShiftModalOpen(false)}
                  className="flex-1 py-3 px-4 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl font-bold text-xs uppercase tracking-wider cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleCloseShift}
                  disabled={openUnclosedSessions.length > 0 || isSubmittingShift}
                  className={`flex-1 py-3 px-4 rounded-xl font-black text-xs uppercase tracking-wider shadow-lg transition-all flex items-center justify-center gap-2 ${
                    openUnclosedSessions.length > 0 || isSubmittingShift
                      ? 'bg-slate-300 text-slate-500 cursor-not-allowed shadow-none border border-slate-300'
                      : 'bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer'
                  }`}
                >
                  <Lock size={16} />
                  <span>{openUnclosedSessions.length > 0 ? `⛔ Bloqueado (${openUnclosedSessions.length} Cuentas)` : 'Confirmar Cierre Z'}</span>
                </button>
              </div>
          </div>
        </motion.div>
      )}

      {/* SHIFT REPORT Z DETAILS INLINE VIEW */}
      {viewingShiftDetails && !viewingReceiptImage && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-5 max-w-2xl mx-auto w-full"
        >
          <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setViewingShiftDetails(null)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold transition-colors cursor-pointer"
              >
                <ArrowLeft size={14} /> Volver a Caja
              </button>
              <div className="flex items-center gap-2.5">
                <Receipt size={20} className="text-emerald-600" />
                <div>
                  <h3 className="font-black text-base text-slate-900">Reporte Z de Cierre de Turno</h3>
                  <p className="text-xs text-slate-400">{viewingShiftDetails.shiftName}</p>
                </div>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden flex flex-col">

              <div className="p-6 space-y-6 font-mono text-xs text-slate-800">
                <div className="border-b border-dashed border-slate-300 pb-4 space-y-1">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Apertura:</span>
                    <span className="font-bold">{new Date(viewingShiftDetails.openedAt).toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Cierre:</span>
                    <span className="font-bold">{viewingShiftDetails.closedAt ? new Date(viewingShiftDetails.closedAt).toLocaleString() : 'En curso'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Responsable:</span>
                    <span className="font-bold">{viewingShiftDetails.closedBy || viewingShiftDetails.openedBy}</span>
                  </div>
                </div>

                <div className="border-b border-dashed border-slate-300 pb-4 space-y-1">
                  <div className="font-bold text-slate-900 text-sm mb-2">Resumen de Ventas</div>
                  <div className="flex justify-between">
                    <span>Efectivo USD:</span>
                    <span className="font-bold">${(viewingShiftDetails.salesSummary?.cashUSD || 0).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Efectivo Bs:</span>
                    <span className="font-bold">Bs. {(viewingShiftDetails.salesSummary?.cashBs || 0).toFixed(2)}</span>
                  </div>
                  {(viewingShiftDetails.salesSummary?.copAmount > 0 || viewingShiftDetails.salesSummary?.copUSD > 0) && (
                    <div className="flex justify-between">
                      <span>Pesos Colombianos (COP):</span>
                      <span className="font-bold">
                        {formatCOP(viewingShiftDetails.salesSummary?.copAmount || 0)} (${(viewingShiftDetails.salesSummary?.copUSD || 0).toFixed(2)})
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span>Pago Móvil:</span>
                    <span className="font-bold">${(viewingShiftDetails.salesSummary?.pagoMovilUSD || 0).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Zelle:</span>
                    <span className="font-bold">${(viewingShiftDetails.salesSummary?.zelleUSD || 0).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Punto de Venta:</span>
                    <span className="font-bold">${(viewingShiftDetails.salesSummary?.tarjetaUSD || 0).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Créditos:</span>
                    <span className="font-bold">${(viewingShiftDetails.salesSummary?.creditoUSD || 0).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-sm text-black pt-2 border-t border-slate-200">
                    <span>Total Consolidado:</span>
                    <span>${(viewingShiftDetails.salesSummary?.totalCollectedUSD || 0).toFixed(2)}</span>
                  </div>
                </div>

                <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-1.5">
                  <div className="font-bold text-slate-900 text-sm mb-2">Cuadre de Efectivo</div>
                  <div className="flex justify-between text-slate-600">
                    <span>Fondo Inicial ($):</span>
                    <span>${(Number(viewingShiftDetails.initialCashUSD) || 0).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Esperado en Caja ($):</span>
                    <span>${(Number(viewingShiftDetails.expectedCashUSD) || 0).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Contado Real ($):</span>
                    <span>${(Number(viewingShiftDetails.actualCashUSD) || 0).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-sm pt-2 border-t border-slate-200">
                    <span>Diferencia:</span>
                    <span className={viewingShiftDetails.differenceUSD >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
                      {viewingShiftDetails.differenceUSD >= 0 ? '+' : ''}${(Number(viewingShiftDetails.differenceUSD) || 0).toFixed(2)}
                    </span>
                  </div>
                </div>

                {viewingShiftDetails.closingNotes && (
                  <div className="text-xs italic bg-amber-50 text-amber-900 p-3 rounded-xl border border-amber-200">
                    <strong>Notas:</strong> {viewingShiftDetails.closingNotes}
                  </div>
                )}
              </div>

              <div className="p-6 bg-slate-50 border-t border-slate-100 flex gap-3">
                <button
                  onClick={() => window.print()}
                  className="flex-1 py-3 px-4 bg-slate-900 hover:bg-black text-white rounded-xl font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2"
                >
                  <Printer size={16} />
                  <span>Imprimir Ticket Z</span>
                </button>
                <button
                  onClick={() => setViewingShiftDetails(null)}
                  className="py-3 px-6 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl font-bold text-xs uppercase tracking-wider"
                >
                  Cerrar
                </button>
              </div>
          </div>
        </motion.div>
      )}

      {/* CANCEL TABLE / DELIVERY ORDER MODAL */}
      {cancellingSessionModal && (
        <div className="fixed inset-0 z-[130] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="inline-flex px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-extrabold uppercase tracking-wider">
                  Anulación de Comanda / Pedido
                </span>
                <h4 className="text-base font-extrabold text-slate-900 mt-1.5">
                  {isDeliverySession(cancellingSessionModal.session)
                    ? `Anular Pedido #${cancellingSessionModal.session.orderNumber || cancellingSessionModal.session.id.slice(-4).toUpperCase()}`
                    : `Anular y Liberar ${formatTableLabel(cancellingSessionModal.session.tableNumber || cancellingSessionModal.session.tableId)}`}
                </h4>
              </div>
              <button
                type="button"
                disabled={cancellingSessionModal.isSubmitting}
                onClick={() => setCancellingSessionModal(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl text-xs space-y-1 text-slate-600">
              <p>
                Esta acción cancelará las órdenes activas de la cuenta, devolverá automáticamente los insumos al inventario (Kardex) y liberará la mesa o pedido.
              </p>
              {cancellingSessionModal.session.paymentStatus === 'validated' && (
                <p className="text-rose-700 font-bold pt-1">
                  El pedido ya tenía un pago validado: también se generará una Nota de Crédito contable para reversar el cobro.
                </p>
              )}
            </div>

            <div>
              <label className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 block mb-1.5">
                Motivo de la Anulación *
              </label>
              <input
                type="text"
                value={cancellingSessionModal.reason}
                onChange={e =>
                  setCancellingSessionModal(prev => (prev ? { ...prev, reason: e.target.value } : null))
                }
                placeholder="Ej. Cliente se retiró, pedido de prueba, error en comanda..."
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 outline-none focus:border-slate-900"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={cancellingSessionModal.isSubmitting}
                onClick={() => setCancellingSessionModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 cursor-pointer"
              >
                Volver
              </button>
              <button
                type="button"
                disabled={cancellingSessionModal.isSubmitting || !cancellingSessionModal.reason.trim()}
                onClick={executeCancelSessionInCaja}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                {cancellingSessionModal.isSubmitting ? 'Anulando...' : 'Confirmar Anulación'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function PendingPaymentCard({ 
  session, 
  exchangeRate, 
  onShowReceipt, 
  onApprove, 
  onReject,
  isProcessing = false
}: { 
  key?: any;
  session: any; 
  exchangeRate: number; 
  onShowReceipt: (src: string) => void;
  onApprove: () => void; 
  onReject: () => void; 
  isProcessing?: boolean;
}) {
  const { tables } = useRestaurantData();
  const { formatPrice, formatCOP, copRate, activeCurrency, currencySymbol } = useCurrency();
  const [items, setItems] = useState<any[]>([]);

  useEffect(() => {
    const accountId = session.pendingPayment?.accountId || 'default';
    const unsub = onSnapshot(
      collection(db, 'sessions', session.id, 'accounts', accountId, 'orders'),
      (snap) => {
        setItems(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      }
    );

    return () => unsub();
  }, [session.id, session.pendingPayment?.accountId]);

  const receiptImage = session.pendingPayment?.receiptImage || session.paymentReceiptImage || null;
  const paymentMethod = session.pendingPayment?.method || session.paymentMethod || 'pago_movil';
  const paymentRef = session.pendingPayment?.reference || session.paymentReference || 'N/A';
  const totalAmount = session.pendingPayment?.totalUSD || session.totalAmount || 0;
  const isCopPending = session.pendingPayment?.currency === 'COP' || ['pesos_cop', 'cop', 'efectivo_cop', 'pesos'].includes((paymentMethod || '').toLowerCase());
  const pendingAmountCOP = isCopPending ? (Number(session.pendingPayment?.amountCOP) || Math.round(totalAmount * (Number(session.pendingPayment?.copRateUsed) || copRate))) : 0;

  return (
    <motion.div 
      layout
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.95 }}
      className="bg-white rounded-[32px] border border-slate-100 p-6 shadow-sm hover:shadow-md transition-shadow flex flex-col justify-between"
    >
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pb-6 border-b border-slate-100">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`text-xs font-black uppercase tracking-widest px-2.5 py-1 rounded-full ${
              paymentMethod === 'zelle' ? 'bg-indigo-50 text-indigo-700' : 
              isCopPending ? 'bg-amber-100 text-amber-900' :
              paymentMethod === 'punto' ? 'bg-blue-50 text-blue-700' :
              ['cash', 'efectivo', 'divisa', 'efectivo_usd'].includes(paymentMethod.toLowerCase()) ? 'bg-emerald-100 text-emerald-800' :
              'bg-emerald-50 text-emerald-700'
            }`}>
              {paymentMethod === 'zelle' ? '📧 Zelle' : 
               isCopPending ? '🇨🇴 Pesos (COP)' :
               paymentMethod === 'punto' ? '💳 Punto de Venta' :
               ['cash', 'efectivo', 'divisa', 'efectivo_usd'].includes(paymentMethod.toLowerCase()) ? `💵 Divisa / Efectivo ${currencySymbol}` :
               paymentMethod === 'mixto' ? '🔄 Mixto' : '📱 Pago Móvil'}
            </span>
            {paymentMethod === 'mixto' ? (
              <span className="text-[10px] text-slate-400 font-mono">
                {session.pendingPayment?.mixedPayments?.length || 0} métodos
              </span>
            ) : (['cash', 'efectivo', 'divisa', 'efectivo_usd'].includes(paymentMethod.toLowerCase()) || (isCopPending && (!paymentRef || paymentRef === 'N/A'))) ? (
              <span className="text-[10px] text-emerald-700 font-bold bg-emerald-50 px-2 py-0.5 rounded-md">
                Sin Ref Obligatoria
              </span>
            ) : (
              <span className="text-[10px] text-slate-400 font-mono">
                Ref: <strong className="text-slate-700">{paymentRef}</strong>
              </span>
            )}
            <span className="text-[10px] text-slate-400 font-bold bg-slate-100 px-2 py-0.5 rounded-full uppercase tracking-wider">
              {session.tableId.startsWith('delivery') 
                ? 'Delivery' 
                : (() => {
                    const t = tables.find((item: any) => item.id === session.tableId);
                    if (t) return formatTableLabel(t.number);
                    if (session.tableNumber) return formatTableLabel(session.tableNumber);
                    if (session.tableId.length < 10) return formatTableLabel(session.tableId);
                    return 'Mesa';
                  })()
              }
            </span>
          </div>

          <div className="space-y-1">
            <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
              <User size={14} className="text-slate-400" />
              {(() => {
                const accountId = session.pendingPayment?.accountId;
                const paidAccount = session.accounts?.find((a: any) => a.id === accountId);
                return paidAccount 
                  ? `Cuenta: ${paidAccount.name}` 
                  : (session.customerName || 'Cliente');
              })()}
            </div>
            {session.customerPhone && (
              <div className="flex items-center gap-1.5 text-xs text-slate-500">
                <Phone size={14} className="text-slate-400" />
                {session.customerPhone}
              </div>
            )}
            {session.customerAddress && (
              <div className="flex items-start gap-1.5 text-xs text-slate-500">
                <MapPin size={14} className="text-slate-400 mt-0.5 shrink-0" />
                <div>
                  <span>{session.customerAddress}</span>
                  {session.deliveryZoneName && (
                    <span className="block font-bold text-[11px] text-amber-800 mt-0.5">
                      Zona: {session.deliveryZoneName} (+${(session.deliveryFee || 0).toFixed(2)})
                    </span>
                  )}
                  {session.deliveryReference && (
                    <span className="block text-[10px] text-slate-500 italic">
                      Ref: {session.deliveryReference}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          {receiptImage && (
            <button 
              type="button"
              onClick={() => onShowReceipt(receiptImage)}
              className="flex items-center gap-1.5 text-xs text-indigo-600 font-extrabold hover:underline bg-indigo-50 border border-indigo-100 px-3 py-1.5 rounded-xl transition-all cursor-pointer"
            >
              <Eye size={14} />
              Ver Imagen de Comprobante
            </button>
          )}

          {paymentMethod === 'mixto' && session.pendingPayment?.mixedPayments && (
            <div className="bg-slate-100 rounded-xl p-2 mt-2 space-y-1">
              <span className="text-[9px] font-bold uppercase text-slate-500 mb-1 block">Detalle Pago Mixto</span>
              {session.pendingPayment.mixedPayments.map((p: any, i: number) => (
                <div key={i} className="flex justify-between items-center text-[10px] bg-white p-1.5 rounded-lg">
                  <span className="uppercase font-bold text-slate-700">{p.method.replace('_', ' ')}</span>
                  <div className="flex gap-2">
                    <span className="text-slate-400 font-mono">{p.reference || '-'}</span>
                    <span className="font-bold text-slate-900">{formatPrice(p.amountUSD)} <span className="text-[9px] text-slate-400 font-medium">({p.currency === "Bs" ? `Bs. ${(p.amountUSD * exchangeRate).toFixed(2)}` : activeCurrency})</span></span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-col justify-between bg-slate-50 p-4 rounded-2xl border border-slate-100">
          <div>
            <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 block mb-1">Monto a Validar</span>
            {session.couponCode && (
              <div className="flex items-center justify-between text-xs text-emerald-700 font-bold mb-1 bg-emerald-50 px-2 py-0.5 rounded-lg border border-emerald-200">
                <span>🏷️ Cupón ({session.couponCode}):</span>
                <span>-{formatPrice(session.couponDiscountUSD || 0)}</span>
              </div>
            )}
            <div className="flex items-baseline justify-between">
              <span className="text-2xl font-black text-black">{formatPrice(totalAmount)}</span>
              <span className="text-xs font-bold text-slate-500">Bs. {(totalAmount * exchangeRate).toFixed(2)}</span>
            </div>
            {isCopPending && (
              <div className="mt-1.5 flex items-center justify-between text-xs bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg">
                <span className="font-bold text-amber-900">🇨🇴 Monto en Pesos:</span>
                <span className="font-black font-mono text-amber-950">{formatCOP(pendingAmountCOP)}</span>
              </div>
            )}
            {(() => {
              const pRecAccName = session.pendingPayment?.receivedFinanceAccountName;
              const pChgAccName = session.pendingPayment?.changeFinanceAccountName;
              const pChgMethodName = session.pendingPayment?.changePaymentMethodName;
              const pChangeUSD = Number(session.pendingPayment?.changeGivenUSD ?? session.changeGivenUSD ?? 0);
              const pMethod = session.pendingPayment?.changeMethod ?? session.changeMethod ?? 'efectivo_usd';
              const pCurr = session.pendingPayment?.changeCurrency ?? session.changeCurrency ?? 'USD';
              const pChangeBs = Number(session.pendingPayment?.changeGivenBs ?? session.changeGivenBs ?? (pChangeUSD * exchangeRate));
              const pChangeCOP = Number(session.pendingPayment?.changeGivenCOP ?? session.changeGivenCOP ?? Math.round(pChangeUSD * copRate));
              const pPm = session.pendingPayment?.vueltoPagoMovilDetails ?? session.vueltoPagoMovilDetails;
              const formattedChange = pMethod === 'pesos_cop' || pCurr === 'COP'
                ? formatCOP(pChangeCOP)
                : (pMethod === 'efectivo_bs' || pMethod === 'pago_movil_vuelto' || pMethod === 'transferencia_vuelto' || pCurr === 'Bs')
                  ? `Bs. ${pChangeBs.toFixed(2)}`
                  : formatPrice(pChangeUSD);
              return (
                <>
                  {pRecAccName && (
                    <div className="mt-1.5 text-[10px] font-bold text-slate-600">
                      🏦 Cuenta receptora: <span className="text-slate-900">{pRecAccName}</span>
                    </div>
                  )}
                  {pChangeUSD > 0.005 && (
                    <div className="mt-2 bg-indigo-50/90 border border-indigo-200 rounded-xl p-2.5 space-y-1 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-extrabold text-indigo-950">
                          {pMethod === 'abono_cliente'
                            ? 'Abono a Saldo a Favor CRM:'
                            : `Vuelto Solicitado (${getChangeMethodLabel(pMethod, activeCurrency, pChgMethodName)}):`}
                        </span>
                        <span className="font-black font-mono text-indigo-900">{formattedChange}</span>
                      </div>
                      {pChgAccName && pMethod !== 'abono_cliente' && (
                        <div className="text-[10px] text-indigo-800 font-semibold">
                          Sale de: {pChgAccName}
                        </div>
                      )}
                      {pMethod !== 'abono_cliente' && pPm && (pPm.phone || pPm.bank || pPm.idNumber) && (
                        <div className="text-[10px] text-indigo-800 font-mono">
                          {[pPm.bank, pPm.phone, pPm.idNumber, pPm.reference ? `Ref: ${pPm.reference}` : ''].filter(Boolean).join(' · ')}
                        </div>
                      )}
                    </div>
                  )}
                </>
              );
            })()}
          </div>

          <div className="mt-4 pt-3 border-t border-slate-200/60">
            <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 block mb-1.5">Artículos del Pedido</span>
            <div className="space-y-1 max-h-[100px] overflow-y-auto pr-1">
              {items.length === 0 ? (
                <span className="text-[10px] text-slate-400 italic">No se recuperaron items del desglose de cuenta</span>
              ) : (
                items.map((item, idx) => (
                  <div key={idx} className="flex justify-between text-xs text-slate-700">
                    <span className="font-semibold">{item.quantity}x <span className="font-normal text-slate-600">{item.itemName}</span></span>
                    <span className="font-mono text-slate-500">{formatPrice(item.price * item.quantity)}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 pt-6 sm:justify-end">
        <button 
          onClick={onReject}
          disabled={isProcessing}
          className="w-full sm:w-auto px-5 py-3 rounded-xl border border-slate-200 hover:border-rose-100 hover:bg-rose-50 text-rose-500 font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <X size={14} />
          <span>Rechazar Pago</span>
        </button>

        <button 
          onClick={onApprove}
          disabled={isProcessing}
          className="w-full sm:w-auto px-6 py-3 rounded-xl bg-black hover:bg-emerald-600 hover:scale-[1.01] text-white font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-all shadow-lg shadow-black/10 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
        >
          {isProcessing ? (
            <>
              <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              <span>Validando...</span>
            </>
          ) : (
            <>
              <Check size={14} />
              <span>Validar Pago</span>
            </>
          )}
        </button>
      </div>
    </motion.div>
  );
}

function CajaTableSessionCard({ session, tables, exchangeRate, serviceChargeEnabled = true, serviceChargePercent = 10, onViewDelivery, onViewPreBill, onOpenTransfer, onPayAndCloseSession, onCancelSession }: { key?: any; session: any; tables: any[]; exchangeRate: number; serviceChargeEnabled?: boolean; serviceChargePercent?: number; onViewDelivery?: (session: any) => void; onViewPreBill?: (session: any) => void; onOpenTransfer?: (session: any) => void; onPayAndCloseSession?: (session: any) => void; onCancelSession?: (session: any) => void }) {
  const { formatPrice } = useCurrency();
  const isDelivery = session.type === 'delivery' || session.tableId?.startsWith('delivery');
  const [orders, setOrders] = useState<any[]>([]);

  useEffect(() => {
    if (!isDelivery || !session.id) return;
    const ordersRef = collection(db, 'sessions', session.id, 'accounts', 'default', 'orders');
    const unsub = onSnapshot(ordersRef, (snap) => {
      setOrders(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    }, (err) => console.error('Error fetching delivery card orders:', err));
    return () => unsub();
  }, [isDelivery, session.id]);
  
  if (isDelivery) {
    const isPickup = session.deliveryType === 'pickup';
    const totalUSD = session.totalAmount || 0;
    const totalBs = totalUSD * exchangeRate;
    const orderNum = session.orderNumber || session.id.substring(0, 4).toUpperCase();

    const allReady = orders.length > 0 && orders.every(o => o.status === 'ready' || o.status === 'delivered');
    const isPreparing = orders.some(o => o.status === 'pending' || o.status === 'preparing');

    return (
      <div className="bg-gradient-to-br from-amber-50/50 to-white rounded-[32px] border border-amber-100 p-6 shadow-sm hover:shadow-md transition-shadow relative overflow-hidden">
        <div className="absolute top-0 right-0 w-32 h-32 bg-amber-500/5 rounded-full translate-x-12 -translate-y-12" />
        <div className="flex justify-between items-start mb-4 pb-4 border-b border-amber-100/60 relative z-10">
          <div>
            <div className="flex items-center gap-2 mb-1 flex-wrap">
              <span className="text-[9px] font-black uppercase tracking-widest text-amber-600 block">
                {isPickup ? 'Retiro en Local (Pickup)' : 'Envío a Domicilio (Delivery)'}
              </span>
              {allReady ? (
                <span className="px-2 py-0.5 rounded-full text-[9px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200 animate-pulse">
                  🔔 ¡Listo para Despachar!
                </span>
              ) : isPreparing ? (
                <span className="px-2 py-0.5 rounded-full text-[9px] font-black bg-amber-100 text-amber-800 border border-amber-200">
                  🍳 En Cocina
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-full text-[9px] font-black bg-slate-100 text-slate-600 border border-slate-200">
                  Pendiente
                </span>
              )}
            </div>
            <h4 className="font-black text-slate-900 text-base">
              Pedido #{orderNum} <span className="text-xs font-medium text-slate-500">({session.customerName})</span>
            </h4>
            {session.waiterName && (
              <span className="text-[10px] text-amber-700 font-extrabold uppercase mt-1 block">
                👤 Creado por: {session.waiterName}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 text-xs text-slate-400 font-medium">
            <Clock size={12} />
            <span>Inició: {new Date(session.startTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
          </div>
        </div>

        <div className="space-y-4 relative z-10">
          <div className="bg-white p-4 rounded-2xl border border-amber-100/50 flex justify-between items-center">
            <div>
              <span className="text-[9px] text-slate-400 uppercase font-black block">Total del Pedido</span>
              <span className="text-lg font-black text-slate-900">{formatPrice(totalUSD)}</span>
            </div>
            <div className="text-right">
              <span className="text-[9px] text-slate-400 uppercase font-black block">En Bolívares</span>
              <span className="text-xs font-bold text-slate-700">Bs. {totalBs.toFixed(2)}</span>
            </div>
          </div>

          <button 
            onClick={() => onViewDelivery?.(session)}
            className="w-full bg-amber-500 hover:bg-amber-600 text-white p-3.5 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 shadow-lg shadow-amber-500/10"
          >
            <ShoppingBag size={14} />
            Ver Detalles y Gestionar
          </button>
        </div>
      </div>
    );
  }

  const table = tables.find(t => t.id === session.tableId);
  const tableName = table
    ? formatTableLabel(table.number, { uppercase: true, padZero: true })
    : formatTableLabel(session.tableNumber || session.tableId, { uppercase: true });
  
  const accounts = session.accounts || [{ id: 'default', name: 'Cuenta 1', status: 'active' }];
  
  return (
    <div className="bg-white rounded-[32px] border border-slate-100 p-6 shadow-sm hover:shadow-md transition-shadow">
      <div className="flex justify-between items-start mb-4 pb-4 border-b border-slate-50 gap-2">
        <div>
          <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 block mb-0.5">Mesa Abierta</span>
          <h4 className="font-black text-slate-900 text-base flex items-center gap-2 flex-wrap">
            <span>{tableName}</span>
            {(session.customerName || session.accounts?.[0]?.name) && (
              <span className="text-xs font-medium text-slate-500">
                ({session.customerName || session.accounts?.[0]?.name})
              </span>
            )}
            {session.clientId && (
              <span className="text-[9px] font-black uppercase bg-emerald-100 text-emerald-800 border border-emerald-200 px-1.5 py-0.5 rounded">
                CRM
              </span>
            )}
          </h4>
          {session.waiterName && (
            <span className="text-[10px] text-indigo-600 font-bold uppercase mt-1 block">
              👤 Atendido por: {session.waiterName}
            </span>
          )}
        </div>
        <div className="flex flex-col items-end gap-2">
          <div className="flex items-center gap-1.5 text-xs text-slate-400 font-medium">
            <Clock size={12} />
            <span>Inició: {new Date(session.startTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap justify-end">
            <button
              type="button"
              onClick={() => onViewPreBill?.(session)}
              className="px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-950 font-extrabold text-xs flex items-center gap-1.5 transition-colors cursor-pointer border border-amber-300/80"
              title="Ver o imprimir pre-cuenta antes de pagar"
            >
              <Printer size={13} className="text-amber-700" />
              <span>Pre-Cuenta</span>
            </button>

            <button
              onClick={() => onOpenTransfer?.(session)}
              className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 font-extrabold text-xs flex items-center gap-1.5 transition-colors cursor-pointer border border-slate-200/60"
              title="Mover de mesa o unir cuentas"
            >
              <RotateCcw size={13} className="rotate-90 text-indigo-500" />
              <span>Mover / Unir</span>
            </button>

            <button
              onClick={() => onPayAndCloseSession?.(session)}
              className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs flex items-center gap-1.5 transition-all shadow-sm shadow-emerald-600/20 cursor-pointer"
              title="Cobrar cuenta en caja y cerrar/liberar mesa"
            >
              <DollarSign size={13} className="text-white" />
              <span>Cobrar y Cerrar Mesa</span>
            </button>

            <button
              type="button"
              onClick={() => onCancelSession?.(session)}
              className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-extrabold text-xs flex items-center gap-1 transition-colors cursor-pointer"
              title="Anular comanda y liberar mesa"
            >
              <X size={13} />
              <span>Anular</span>
            </button>
          </div>
        </div>
      </div>

      <div className="space-y-4">
        {accounts.map((acc: any) => (
          <CajaAccountRow
            key={acc.id}
            sessionId={session.id}
            account={acc}
            exchangeRate={exchangeRate}
            serviceChargeEnabled={serviceChargeEnabled}
            serviceChargePercent={serviceChargePercent}
          />
        ))}
      </div>
    </div>
  );
}

function CajaAccountRow({ sessionId, account, exchangeRate, serviceChargeEnabled = true, serviceChargePercent = 10 }: { key?: any; sessionId: string; account: any; exchangeRate: number; serviceChargeEnabled?: boolean; serviceChargePercent?: number }) {
  const { formatPrice } = useCurrency();
  const [orders, setOrders] = useState<any[]>([]);

  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, 'sessions', sessionId, 'accounts', account.id, 'orders'),
      (snap) => {
        setOrders(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      }
    );
    return () => unsub();
  }, [sessionId, account.id]);

  const subtotalUSD = orders.reduce((acc, o) => acc + ((o.price || 0) * (o.quantity || 1)), 0);
  const serviceUSD = serviceChargeEnabled && subtotalUSD > 0
    ? Number((subtotalUSD * (serviceChargePercent / 100)).toFixed(2))
    : 0;
  const totalUSD = Number((subtotalUSD + serviceUSD).toFixed(2));
  const totalBs = totalUSD * exchangeRate;

  // Group status counts
  const pendingCount = orders.filter(o => o.status === 'pending').length;
  const preparingCount = orders.filter(o => o.status === 'preparing').length;
  const readyCount = orders.filter(o => o.status === 'ready').length;
  const deliveredCount = orders.filter(o => o.status === 'delivered').length;

  return (
    <div className="bg-slate-50 rounded-2xl p-4 border border-slate-100 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <span className="font-bold text-xs text-slate-800">{account.name}</span>
          <span className={`text-[8px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full ${
            account.status === 'paid' 
              ? 'bg-emerald-100 text-emerald-800' 
              : 'bg-amber-100 text-amber-800 animate-pulse'
          }`}>
            {account.status === 'paid' ? 'Pagada' : 'Por Pagar'}
          </span>
        </div>

        {/* Order status summary tags */}
        <div className="flex flex-wrap gap-1.5 pt-1">
          {orders.length === 0 ? (
            <span className="text-[10px] text-slate-400 italic">Sin pedidos aún</span>
          ) : (
            <>
              {pendingCount > 0 && <span className="text-[9px] bg-slate-200 text-slate-700 font-bold px-1.5 py-0.5 rounded-md">Espera: {pendingCount}</span>}
              {preparingCount > 0 && <span className="text-[9px] bg-amber-100 text-amber-800 font-bold px-1.5 py-0.5 rounded-md">Cocina: {preparingCount}</span>}
              {readyCount > 0 && <span className="text-[9px] bg-emerald-100 text-emerald-800 font-bold px-1.5 py-0.5 rounded-md">Listo: {readyCount}</span>}
              {deliveredCount > 0 && <span className="text-[9px] bg-slate-100 text-slate-500 font-bold px-1.5 py-0.5 rounded-md">Entregado: {deliveredCount}</span>}
            </>
          )}
        </div>
      </div>

      <div className="text-right flex flex-col items-end shrink-0">
        <span className="text-sm font-black text-slate-900">{formatPrice(totalUSD)}</span>
        {serviceUSD > 0 && (
          <span className="text-[9px] font-semibold text-slate-500">
            Sub {formatPrice(subtotalUSD)} + {serviceChargePercent}% ({formatPrice(serviceUSD)})
          </span>
        )}
        <span className="text-[9px] font-bold text-rose-600">Bs. {totalBs.toFixed(2)}</span>
      </div>
    </div>
  );
}

function CreditApprovalCard({ session, exchangeRate, currentUser, onApprove, onReject }: { 
  key?: any;
  session: any; 
  exchangeRate: number; 
  currentUser?: any;
  onApprove: () => void; 
  onReject: () => void; 
}) {
  const { tables, settings } = useRestaurantData();
  const { formatPrice } = useCurrency();
  const client = session.pendingPayment?.creditClient || {};
  const totalAmount = session.pendingPayment?.totalUSD || session.totalAmount || 0;

  const isCashierApprovalAllowed = (settings as any)?.allowCashierCreditApproval !== false;
  const isAdmin = currentUser?.role === 'admin' || localStorage.getItem('user_role') === 'admin' || currentUser?.role === 'administrador';
  const isBlockedForCashier = !isCashierApprovalAllowed && !isAdmin;

  return (
    <motion.div 
      layout
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.95 }}
      className="bg-white rounded-[32px] border border-rose-100 p-6 shadow-sm hover:shadow-md transition-shadow flex flex-col"
    >
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pb-6 border-b border-slate-100">
        <div className="space-y-4">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-black uppercase tracking-widest text-rose-600 bg-rose-50 px-2.5 py-1 rounded-full">
              💳 Solicitud de Crédito
            </span>
            <span className="text-[9px] font-bold text-slate-400">
              {session.tableId.startsWith('delivery') 
                ? 'Delivery' 
                : (() => {
                    const t = tables.find((item: any) => item.id === session.tableId);
                    if (t) return formatTableLabel(t.number);
                    if (session.tableNumber) return formatTableLabel(session.tableNumber);
                    if (session.tableId.length < 10) return formatTableLabel(session.tableId);
                    return 'Mesa';
                  })()
              }
            </span>
            {session.waiterName && (
              <span className="text-[10px] bg-indigo-50 text-indigo-600 font-extrabold uppercase px-2 py-0.5 rounded-lg">
                👤 Solicitante: {session.waiterName}
              </span>
            )}
          </div>

          <div className="space-y-2 text-xs">
            <div>
              <span className="text-[9px] text-slate-400 uppercase font-bold block">Nombre del Cliente</span>
              <span className="font-bold text-slate-950 text-sm flex items-center gap-1">
                <User size={12} className="text-slate-400" />
                {client.nombre || 'N/A'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="text-[9px] text-slate-400 uppercase font-bold block">Teléfono</span>
                <span className="font-bold font-mono text-indigo-600">{client.tlf || 'N/A'}</span>
              </div>
              <div>
                <span className="text-[9px] text-slate-400 uppercase font-bold block">Cédula / ID</span>
                <span className="font-bold font-mono text-slate-800">{client.cedula || 'N/A'}</span>
              </div>
            </div>
            <div>
              <span className="text-[9px] text-slate-400 uppercase font-bold block">Correo Electrónico</span>
              <span className="font-medium text-slate-700">{client.email || 'N/A'}</span>
            </div>
            <div>
              <span className="text-[9px] text-slate-400 uppercase font-bold block">Dirección de Domicilio</span>
              <span className="font-medium text-slate-600">{client.direccion || 'N/A'}</span>
            </div>
          </div>
        </div>

        <div className="flex flex-col justify-between bg-slate-50 p-5 rounded-2xl border border-slate-100">
          <div>
            <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 block mb-1">Monto del Crédito</span>
            <div className="flex items-baseline justify-between">
              <span className="text-2xl font-black text-rose-700">{formatPrice(totalAmount)}</span>
              <span className="text-xs font-bold text-slate-500">Bs. {(totalAmount * exchangeRate).toFixed(2)}</span>
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-200">
            {isBlockedForCashier ? (
              <div className="flex gap-2 items-center text-[10px] text-rose-800 bg-rose-50 p-2.5 rounded-xl border border-rose-200">
                <Lock size={14} className="text-rose-600 shrink-0" />
                <span>Solo Administradores pueden autorizar créditos (Desactivado para Cajeros en Ajustes).</span>
              </div>
            ) : (
              <div className="flex gap-2 items-center text-[10px] text-amber-800 bg-amber-50 p-2.5 rounded-xl border border-amber-100/50">
                <AlertCircle size={14} className="text-amber-600 shrink-0" />
                <span>Esta solicitud requiere validación y aprobación antes de ser registrada.</span>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 pt-6 sm:justify-end">
        <button 
          onClick={() => {
            if (isBlockedForCashier) {
              alert('⚠️ La aprobación/denegación de crédito por el cajero está desactivada en Ajustes. Solicita autorización a un Administrador.');
              return;
            }
            onReject();
          }}
          className="w-full sm:w-auto px-5 py-3 rounded-xl border border-slate-100 hover:border-rose-100 hover:bg-rose-50 text-rose-500 font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 transition-all"
        >
          <X size={14} />
          Denegar Crédito
        </button>

        <button 
          onClick={() => {
            if (isBlockedForCashier) {
              alert('⚠️ La aprobación de crédito por el cajero está desactivada en Ajustes. Solicita autorización a un Administrador.');
              return;
            }
            onApprove();
          }}
          className={`w-full sm:w-auto px-6 py-3 rounded-xl font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 transition-all ${
            isBlockedForCashier
              ? 'bg-slate-300 text-slate-500 cursor-not-allowed'
              : 'bg-black hover:bg-emerald-600 hover:scale-[1.01] text-white shadow-lg shadow-black/10 cursor-pointer'
          }`}
          title={isBlockedForCashier ? 'Requiere aprobación de un Administrador (desactivado para Cajero en Ajustes)' : 'Aprobar Crédito'}
        >
          {isBlockedForCashier ? <Lock size={14} /> : <Check size={14} />}
          {isBlockedForCashier ? 'Requiere Administrador' : 'Aprobar Crédito'}
        </button>
      </div>
    </motion.div>
  );
}
