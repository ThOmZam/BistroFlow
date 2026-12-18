import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { inventoryService } from '../services/inventoryService';
import NumericInput from '../components/NumericInput';
import { 
  Users, 
  Plus, 
  Minus,
  ShoppingBag, 
  ChevronRight, 
  Search,
  CheckCircle2,
  Clock,
  CreditCard,
  Banknote,
  Receipt,
  X,
  Trash2,
  AlertCircle,
  Phone,
  MapPin,
  Navigation,
  ExternalLink,
  Info,
  Check,
  Star,
  Scissors,
  UserCheck,
  UserPlus,
  Lock,
  AlertTriangle,
  Ticket,
  Flame,
  Zap,
  ArrowLeft,
  Copy,
  Sparkles,
  ShieldCheck,
  Printer,
  List,
  LayoutGrid,
  ArrowRightLeft
} from 'lucide-react';
import { collection, addDoc, serverTimestamp, doc, updateDoc, onSnapshot, getDocs, collectionGroup, query, where, getDoc, deleteDoc } from 'firebase/firestore';
import { logAction } from '../lib/logger';
import { sanitizeExternalHttpUrl } from '../lib/urlUtils';
import { db } from '../lib/firebase';
import { useRestaurantData, DEFAULT_PAYMENT_METHODS } from '../hooks/useRestaurantData';
import { playClickSound, playSuccessSound, playErrorSound } from '../lib/audio';
import { Table, MenuItem, MenuItemVariant, Session, CourseType, CourseStatus, ExtraOption, PaymentMethodItem, Coupon, SelectedCustomOption, CustomDishGroup, CustomDishOption } from '../types';
import { useBookmarks } from '../lib/bookmarks';
import { getMenuItemStockAlert, getVariantStockAlert, getEffectiveRecipeForVariant, getCustomOptionStockAlert } from '../lib/stockUtils';
import { useCurrency } from '../context/CurrencyContext';
import { printKitchenTicket, KitchenTicketItem } from '../lib/printer';
import CurrencySelector from '../components/CurrencySelector';
import { DivisaCashCalculator, VueltoDeliverySelector } from '../components/DivisaCashCalculator';
import {
  buildVueltoDetails,
  recordCrossCurrencyVuelto,
  redeemClientAbono,
  type ChangeCurrency,
  type ChangeMethod
} from '../lib/vueltoHelper';
import {
  findAccountsForMethod,
  isIgtfEligibleMethod,
  normalizeMethodCode
} from '../lib/financeAccounts';
import { formatTableLabel, stripMesaPrefix, resolveMenuItemImage } from '../lib/tableUtils';
import ThermalReceiptTicket, { ThermalReceiptData } from '../components/ThermalReceiptTicket';

export default function WaiterView({ currentUser }: { currentUser?: any }) {
  const { tables, menu, ingredients, activeSessions, settings, coupons, financeAccounts } = useRestaurantData();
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
  const exchangeRate = currentRateBs || settings?.exchangeRate || 874.73;
  const brandColor = (settings as any)?.brandColor || localStorage.getItem('restaurant_brand_color') || '#2563eb';
  const [selectedTable, setSelectedTable] = useState<Table | null>(null);

  // Listen for global search selection
  useEffect(() => {
    const handleSelectTable = (e: any) => {
      if (e.detail?.tableId) {
        const foundTable = tables.find(t => t.id === e.detail.tableId || String(t.number) === String(e.detail.tableNumber));
        if (foundTable) {
          setSelectedTable(foundTable);
        }
      }
    };
    window.addEventListener('select_table', handleSelectTable);
    return () => window.removeEventListener('select_table', handleSelectTable);
  }, [tables]);

  // Notify TopBar to hide global search bar when inside a table comanda
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('table_modal_state', { detail: { isOpen: !!selectedTable } }));
    return () => {
      window.dispatchEvent(new CustomEvent('table_modal_state', { detail: { isOpen: false } }));
    };
  }, [selectedTable]);
  const [cart, setCart] = useState<{ 
    item: MenuItem; 
    qty: number; 
    note?: string; 
    excludedIngredientIds?: string[];
    course?: CourseType;
    courseStatus?: CourseStatus;
    seatNumber?: number;
    selectedExtras?: ExtraOption[];
    selectedVariant?: MenuItemVariant;
    selectedCustomOptions?: SelectedCustomOption[];
  }[]>([]);
  const [selectedExtras, setSelectedExtras] = useState<ExtraOption[]>([]);
  const [selectedVariant, setSelectedVariant] = useState<MenuItemVariant | null>(null);
  const [selectedCustomChoices, setSelectedCustomChoices] = useState<{ [groupId: string]: string[] }>({});
  const [selectedItem, setSelectedItem] = useState<MenuItem | null>(null);
  const [modalQty, setModalQty] = useState(1);
  const [excludedIds, setExcludedIds] = useState<string[]>([]);
  const [extraNote, setExtraNote] = useState<string>('');
  const [category, setCategory] = useState('All');
  const [activeTab, setActiveTab] = useState<'menu' | 'bill'>('menu');
  const [activeAccountId, setActiveAccountId] = useState('default');
  const [activeOrders, setActiveOrders] = useState<any[]>([]);
  const [readyOrdersList, setReadyOrdersList] = useState<any[]>([]);
  const [posTransferSession, setPosTransferSession] = useState<any | null>(null);
  const [posTargetTableId, setPosTargetTableId] = useState<string>('');
  const [posTransferAction, setPosTransferAction] = useState<'move' | 'merge'>('move');
  const [isPosTransferring, setIsPosTransferring] = useState(false);
  const [waiterCancelModal, setWaiterCancelModal] = useState<{
    session: any;
    table: Table;
    reason: string;
    isSubmitting: boolean;
  } | null>(null);
  const [waiterToast, setWaiterToast] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);
  const showWaiterToast = (message: string, type: 'success' | 'error' | 'info' = 'success') => {
    setWaiterToast({ type, message });
    setTimeout(() => {
      setWaiterToast(prev => (prev?.message === message ? null : prev));
    }, 4500);
  };
  const [isSubmittingPayment, setIsSubmittingPayment] = useState(false);
  const [activeShift, setActiveShift] = useState<any | null>(null);
  const [menuSearch, setMenuSearch] = useState('');
  const [showMenuSearch, setShowMenuSearch] = useState(false);
  const [tableFilter, setTableFilter] = useState<'all' | 'free' | 'occupied' | 'ready'>('all');
  const [showReadyDetails, setShowReadyDetails] = useState(true);
  const { isBookmarked, toggleBookmark } = useBookmarks();

  // Cuentas del Día (POS inline full-screen view + direct Thermal Ticket viewer for Mesero / Cajero / Admin)
  const [showDailyAccountsView, setShowDailyAccountsView] = useState(false);
  const [dailySearch, setDailySearch] = useState('');
  const [dailyTypeFilter, setDailyTypeFilter] = useState<'all' | 'dinein' | 'delivery'>('all');
  const [dailyScope, setDailyScope] = useState<'today' | 'shift' | 'all'>('today');
  const [dailyViewMode, setDailyViewMode] = useState<'list' | 'cards'>('list');
  const [posCompletedSessions, setPosCompletedSessions] = useState<any[]>([]);
  const [posTransactions, setPosTransactions] = useState<any[]>([]);
  const [viewingTicketData, setViewingTicketData] = useState<ThermalReceiptData | null>(null);
  const [isLoadingTicket, setIsLoadingTicket] = useState(false);

  React.useEffect(() => {
    const unsub = onSnapshot(collection(db, 'cashShifts'), (snap) => {
      const openShift = snap.docs.map(doc => ({ id: doc.id, ...doc.data() })).find((s: any) => s.status === 'open');
      setActiveShift(openShift || null);
    });
    const unsubComp = onSnapshot(query(collection(db, 'sessions'), where('status', '==', 'completed')), (snap) => {
      setPosCompletedSessions(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    });
    const unsubTx = onSnapshot(collection(db, 'transactions'), (snap) => {
      setPosTransactions(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    });
    return () => {
      unsub();
      unsubComp();
      unsubTx();
    };
  }, []);

  const isPosDeliverySession = (s: any) => {
    return (
      s?.type === 'delivery' ||
      s?.type === 'pickup' ||
      s?.type === 'takeout' ||
      Boolean(s?.deliveryType) ||
      s?.tableId === 'delivery' ||
      s?.tableId === 'pickup' ||
      (typeof s?.tableId === 'string' && (s.tableId.startsWith('delivery') || s.tableId.startsWith('pickup')))
    );
  };

  const allPosReconciledAccounts = useMemo(() => {
    const sessionsById = new Map<string, any>();
    posCompletedSessions.forEach(s => sessionsById.set(s.id, s));
    activeSessions.forEach(s => sessionsById.set(s.id, s));

    const txGroups = new Map<string, any[]>();
    posTransactions.forEach((tx: any) => {
      if (tx.voided) return;
      // Exclude CRM debt repayments from invoiced restaurant accounts
      if (String(tx.sessionId || '').startsWith('crm-debt-')) return;
      const amt = Number(tx.amount ?? (tx.amountCents ? tx.amountCents / 100 : 0));
      if (amt <= 0.009) return;
      const key = tx.isPartialPayment
        ? `partial_${tx.id}`
        : tx.sessionId
          ? `${tx.sessionId}__${tx.accountId || 'default'}`
          : `tx_${tx.id}`;
      const list = txGroups.get(key) || [];
      list.push(tx);
      txGroups.set(key, list);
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
          creditClient: baseSession?.payment?.creditClient || null
        }
      });
    });

    const fallbackCandidates = [
      ...activeSessions.filter(s => s.paymentStatus === 'validated' || Boolean(s.payment)),
      ...posCompletedSessions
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
  }, [posTransactions, activeSessions, posCompletedSessions, exchangeRate]);

  const activeShiftStartTimePos = activeShift?.openedAt ? new Date(activeShift.openedAt).getTime() : 0;
  // Strictly invoiced TODAY (lo facturado hoy)
  const todayPosAccounts = useMemo(() => {
    const todayStr = new Date().toDateString();
    return allPosReconciledAccounts.filter((entry) => {
      const ts = entry.payment?.timestamp || entry.completedAt || entry.createdAt || entry.startTime;
      if (!ts) return false;
      const d = new Date(ts);
      return !Number.isNaN(d.getTime()) && d.toDateString() === todayStr;
    });
  }, [allPosReconciledAccounts]);

  const shiftPosAccounts = useMemo(() => {
    const todayStr = new Date().toDateString();
    return allPosReconciledAccounts.filter((entry) => {
      const ts = entry.payment?.timestamp || entry.completedAt || entry.createdAt || entry.startTime;
      if (!ts) return false;
      const d = new Date(ts);
      if (Number.isNaN(d.getTime())) return false;
      const isToday = d.toDateString() === todayStr;
      const isInActiveShift = activeShift && activeShiftStartTimePos > 0 && d.getTime() >= activeShiftStartTimePos;
      return isToday || isInActiveShift;
    });
  }, [allPosReconciledAccounts, activeShift, activeShiftStartTimePos]);

  const buildPosReceiptData = (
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
    const isDel = isPosDeliverySession(session);
    const matchedTable = tables.find((t: any) => t.id === session.tableId || String(t.number) === String(session.tableNumber));
    const tableLabel = isDel
      ? undefined
      : matchedTable
        ? formatTableLabel(matchedTable.number)
        : session.tableName
          ? formatTableLabel(session.tableName)
          : session.tableNumber
            ? formatTableLabel(session.tableNumber)
            : undefined;

    const crmClient = session.clientId ? clients.find((c: any) => c.id === session.clientId) : null;
    const isCredit = !isPreBill && (session.payment?.method || session.paymentMethod) === 'credito';
    const paidAccount = session.accounts?.find((a: any) => a.id === (session._accountId || session.payment?.accountId) || a.status === 'paid');
    const activeAcc = session.accounts?.find((a: any) => a.id === (session._accountId || 'default'));
    const baseName = isCredit
      ? session.payment?.creditClient?.nombre
      : session.customerName || crmClient?.name || paidAccount?.name || activeAcc?.name || session.accounts?.[0]?.name || '';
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
      : Number(session.payment?.totalUSD ?? session.pendingPayment?.totalUSD ?? session.totalAmount ?? 0);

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
    const finalItems = mappedItems.length > 0
      ? mappedItems
      : [{ name: tableLabel ? `Consumo ${tableLabel}` : 'Consumo Registrado', qty: 1, price: Math.max(0, totalAmount - deliveryFee) }];

    const computedTotal = totalAmount > 0
      ? totalAmount
      : Math.max(0, itemsSubtotal - discountAmt + serviceAmt + deliveryFee);

    return {
      id: session.id,
      isPreBill,
      timestamp: isPreBill
        ? new Date().toISOString()
        : (session.payment?.timestamp || session.completedAt || session.createdAt || session.startTime || new Date().toISOString()),
      customerName: customerDisplay,
      customerPhone: session.customerPhone || session.payment?.creditClient?.tlf || crmClient?.phone,
      customerCedula: session.customerCedula || session.payment?.creditClient?.cedula || crmClient?.cedula,
      customerAddress: session.customerAddress || session.payment?.creditClient?.direccion || crmClient?.address,
      deliveryType: session.deliveryType || (isDel ? (session.type === 'pickup' || session.type === 'takeout' ? 'pickup' : 'delivery') : 'dinein'),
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
        paymentReference: session.payment?.reference && session.payment.reference !== 'N/A'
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

  const openPosReceiptTicket = async (session: any, preloadedOrders?: any[]) => {
    if (!session) return;
    if (preloadedOrders && preloadedOrders.length > 0) {
      setViewingTicketData(buildPosReceiptData(session, preloadedOrders));
      return;
    }
    setIsLoadingTicket(true);
    try {
      const targetAccountId = session._accountId || session.payment?.accountId;
      const allAccounts = session.accounts && session.accounts.length > 0
        ? session.accounts
        : [{ id: targetAccountId || 'default', name: 'Única' }];
      const accountsList = targetAccountId && allAccounts.length > 1
        ? allAccounts.filter((a: any) => a.id === targetAccountId)
        : allAccounts;
      const effectiveAccounts = accountsList.length > 0 ? accountsList : allAccounts;
      const fetchedOrders: any[] = [];
      for (const acc of effectiveAccounts) {
        const accId = acc.id || 'default';
        const snap = await getDocs(collection(db, 'sessions', session.id, 'accounts', accId, 'orders'));
        snap.forEach((docSnap) => {
          fetchedOrders.push({ id: docSnap.id, accountId: accId, accountName: acc.name, ...docSnap.data() });
        });
      }
      setViewingTicketData(buildPosReceiptData(session, fetchedOrders));
    } catch (err) {
      console.error('Error loading POS ticket orders:', err);
      setViewingTicketData(buildPosReceiptData(session, []));
    } finally {
      setIsLoadingTicket(false);
    }
  };

  const openPreBillTicket = (session: any) => {
    if (!session || !selectedTable) return;
    const preBillTotal = Number(finalTotal.toFixed(2));
    const preBillSession = {
      ...session,
      _accountId: activeAccountId
    };
    setViewingTicketData(
      buildPosReceiptData(preBillSession, activeOrders, {
        isPreBill: true,
        overrideSubtotal: activeOrdersTotal,
        overrideDiscount: waiterCouponDiscount,
        overrideServiceCharge: tipAmount,
        overrideTotal: preBillTotal
      })
    );
  };

  React.useEffect(() => {
    const q = query(collectionGroup(db, 'orders'), where('status', '==', 'ready'));
    const unsub = onSnapshot(q, (snap) => {
      setReadyOrdersList(snap.docs.map(doc => ({ id: doc.id, ...doc.data(), docRefPath: doc.ref.path })));
    }, (err) => {
      console.error('Error loading ready orders:', err);
    });
    return () => unsub();
  }, []);

  const activeReadyOrders = useMemo(() => {
    const activeIds = new Set(activeSessions.map(s => s.id));
    return readyOrdersList.filter(o => {
      const m = o.docRefPath?.match(/sessions\/([^/]+)/);
      return m ? activeIds.has(m[1]) : false;
    });
  }, [readyOrdersList, activeSessions]);

  // CRM Clients state
  const [clients, setClients] = useState<any[]>([]);

  useEffect(() => {
    const unsubClients = onSnapshot(collection(db, 'clients'), (snap) => {
      setClients(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    });
    return () => unsubClients();
  }, []);

  const categories = ['All', ...new Set(menu.map(m => m.category))];
  const filteredMenu = menu.filter(item => {
    const matchesCategory = category === 'All' || item.category === category;
    const matchesSearch = item.name.toLowerCase().includes(menuSearch.toLowerCase());
    return matchesCategory && matchesSearch;
  });

  const filteredTables = [...tables]
    .filter(t => {
      if (tableFilter === 'free') return t.status === 'free';
      if (tableFilter === 'occupied') return t.status === 'occupied';
      if (tableFilter === 'ready') {
        const session = activeSessions.find(s => s.tableId === t.id);
        return session && activeReadyOrders.some(o => o.docRefPath?.includes(`/sessions/${session.id}/`));
      }
      return true;
    })
    .sort((a, b) => {
      const aStr = String(a.number ?? '').trim();
      const bStr = String(b.number ?? '').trim();
      const aNumMatch = aStr.match(/\d+/);
      const bNumMatch = bStr.match(/\d+/);
      const aIsPureNum = /^\s*(mesa\s*)?\d+\s*$/i.test(aStr);
      const bIsPureNum = /^\s*(mesa\s*)?\d+\s*$/i.test(bStr);
      if (aIsPureNum && bIsPureNum) {
        return Number(aNumMatch![0]) - Number(bNumMatch![0]);
      }
      if (aIsPureNum !== bIsPureNum) return aIsPureNum ? -1 : 1;
      return aStr.localeCompare(bStr, 'es', { numeric: true });
    });

  const getSessionForTable = (tableId: string) => {
    if (tableId.startsWith('delivery-')) {
      return activeSessions.find(s => s.id === tableId.replace('delivery-', ''));
    }
    const targetTbl = tables.find(t => t.id === tableId || String(t.number) === String(tableId));
    const tblNum = targetTbl ? targetTbl.number : (parseInt(tableId.replace(/\D/g, '')) || null);

    return activeSessions.find(s => 
      s.tableId === tableId || 
      (tblNum !== null && (
        String(s.tableNumber) === String(tblNum) || 
        s.tableId === String(tblNum) || 
        s.tableId === `table-${tblNum}` || 
        s.tableId === `Mesa ${tblNum}` ||
        s.tableId === `mesa-${tblNum}`
      ))
    );
  };

  const handleFreeTable = async (tableToFree: Table) => {
    const tblNum = tableToFree.number;
    const tblId = tableToFree.id;

    // 1. Find ALL active sessions associated with this table number or ID
    const matchingSessions = activeSessions.filter(s => 
      s.tableId === tblId || 
      String(s.tableNumber) === String(tblNum) || 
      s.tableId === String(tblNum) || 
      s.tableId === `table-${tblNum}` || 
      s.tableId === `Mesa ${tblNum}` ||
      s.tableId === `mesa-${tblNum}`
    );

    // 2. Mark all matching sessions as completed & mark kitchen orders as delivered
    for (const s of matchingSessions) {
      const accs = s.accounts || [{ id: 'default', name: 'Cuenta 1', status: 'active' }];
      for (const acc of accs) {
        try {
          const oSnap = await getDocs(collection(db, 'sessions', s.id, 'accounts', acc.id || 'default', 'orders'));
          await Promise.all(
            oSnap.docs
              .filter(d => d.data().status !== 'delivered' && d.data().status !== 'cancelled')
              .map(d => updateDoc(doc(db, 'sessions', s.id, 'accounts', acc.id || 'default', 'orders', d.id), { status: 'delivered' }))
          );
        } catch (err) {
          console.warn('Error marking freed table orders delivered:', err);
        }
      }
      await updateDoc(doc(db, 'sessions', s.id), { 
        status: 'completed',
        paymentStatus: 'validated'
      }).catch(console.error);
    }

    // 3. Mark all matching table documents in 'tables' collection as free
    const matchingTables = tables.filter(t => t.id === tblId || String(t.number) === String(tblNum));
    for (const mt of matchingTables) {
      await updateDoc(doc(db, 'tables', mt.id), { status: 'free' }).catch(console.error);
    }
    await updateDoc(doc(db, 'tables', tblId), { status: 'free' }).catch(() => {});

    // Write audit log
    const waiterName = currentUser?.name || localStorage.getItem('demo_user_name') || 'Mesero';
    await logAction('order', waiterName, 'Liberó y cerró mesa', formatTableLabel(tblNum));

    playSuccessSound();
    setSelectedTable(null);
    alert(`⚡ ${formatTableLabel(tblNum)} liberada y cerrada exitosamente.`);
  };

  const handlePosExecuteTableTransfer = async () => {
    if (!posTransferSession || !posTargetTableId) return;
    const targetTable = tables.find(t => t.id === posTargetTableId || String(t.number) === String(posTargetTableId));
    if (!targetTable) return;

    const sourceTableId = posTransferSession.tableId;
    const sourceTable = tables.find(t => t.id === sourceTableId || String(t.number) === String(sourceTableId) || String(t.number) === String(posTransferSession.tableNumber));

    setIsPosTransferring(true);
    try {
      if (posTransferAction === 'move') {
        await updateDoc(doc(db, 'sessions', posTransferSession.id), {
          tableId: targetTable.id,
          tableNumber: targetTable.number
        });
        await updateDoc(doc(db, 'tables', targetTable.id), { status: 'occupied' }).catch(() => {});
        const otherOnSource = activeSessions.filter(s => s.id !== posTransferSession.id && (s.tableId === sourceTableId || String(s.tableNumber) === String(sourceTable?.number)));
        if (otherOnSource.length === 0 && sourceTable) {
          await updateDoc(doc(db, 'tables', sourceTable.id), { status: 'free' }).catch(() => {});
        }
        await logAction('order', currentUser?.name || 'Mesero', 'Movió Mesa (POS)', `Movió comanda de ${formatTableLabel(posTransferSession.tableNumber || posTransferSession.tableId)} a ${formatTableLabel(targetTable.number)}`);
        playSuccessSound();
        setSelectedTable({ ...targetTable, status: 'occupied' });
        setPosTransferSession(null);
        alert(`⚡ Comanda movida exitosamente a ${formatTableLabel(targetTable.number)}.`);
      } else {
        const existingTargetSession = activeSessions.find(s => s.id !== posTransferSession.id && (s.tableId === targetTable.id || String(s.tableNumber) === String(targetTable.number)));
        if (existingTargetSession) {
          const sourceAccounts = posTransferSession.accounts || [{ id: 'default', name: 'Cuenta 1', status: 'active' }];
          const targetAccounts = existingTargetSession.accounts || [{ id: 'default', name: 'Cuenta 1', status: 'active' }];
          for (const sAcc of sourceAccounts) {
            const sourceOrdersSnap = await getDocs(collection(db, 'sessions', posTransferSession.id, 'accounts', sAcc.id, 'orders'));
            const targetAccId = targetAccounts.find((ta: any) => ta.name === sAcc.name)?.id || targetAccounts[0]?.id || 'default';
            for (const orderDoc of sourceOrdersSnap.docs) {
              const orderData = orderDoc.data();
              await addDoc(collection(db, 'sessions', existingTargetSession.id, 'accounts', targetAccId, 'orders'), {
                ...orderData,
                transferredFromSessionId: posTransferSession.id
              });
              await deleteDoc(doc(db, 'sessions', posTransferSession.id, 'accounts', sAcc.id, 'orders', orderDoc.id)).catch(() => {});
            }
          }
          const mergedAccounts = [...targetAccounts];
          for (const sAcc of sourceAccounts) {
            if (!mergedAccounts.some((ta: any) => ta.id === sAcc.id || ta.name === sAcc.name)) {
              mergedAccounts.push(sAcc);
            }
          }
          await updateDoc(doc(db, 'sessions', existingTargetSession.id), {
            accounts: mergedAccounts,
            totalAmount: (existingTargetSession.totalAmount || 0) + (posTransferSession.totalAmount || 0)
          });
          await deleteDoc(doc(db, 'sessions', posTransferSession.id));
          if (sourceTable) {
            const otherOnSource = activeSessions.filter(s => s.id !== posTransferSession.id && (s.tableId === sourceTableId || String(s.tableNumber) === String(sourceTable?.number)));
            if (otherOnSource.length <= 1) {
              await updateDoc(doc(db, 'tables', sourceTable.id), { status: 'free' }).catch(() => {});
            }
          }
          await updateDoc(doc(db, 'tables', targetTable.id), { status: 'occupied' }).catch(() => {});
          await logAction('order', currentUser?.name || 'Mesero', 'Unió Mesas (POS)', `Unió ${formatTableLabel(posTransferSession.tableNumber || posTransferSession.tableId)} con ${formatTableLabel(targetTable.number)}`);
          playSuccessSound();
          setSelectedTable({ ...targetTable, status: 'occupied' });
          setPosTransferSession(null);
          alert(`🤝 Mesas unidas exitosamente en ${formatTableLabel(targetTable.number)}.`);
        } else {
          await updateDoc(doc(db, 'sessions', posTransferSession.id), { tableId: targetTable.id, tableNumber: targetTable.number });
          await updateDoc(doc(db, 'tables', targetTable.id), { status: 'occupied' }).catch(() => {});
          if (sourceTable) await updateDoc(doc(db, 'tables', sourceTable.id), { status: 'free' }).catch(() => {});
          playSuccessSound();
          setSelectedTable({ ...targetTable, status: 'occupied' });
          setPosTransferSession(null);
        }
      }
    } catch (err) {
      console.error('Error in POS transfer/merge:', err);
      playErrorSound();
      showWaiterToast('Error al transferir o unir la mesa.', 'error');
    } finally {
      setIsPosTransferring(false);
    }
  };

  const executeWaiterCancelSession = async () => {
    if (!waiterCancelModal || waiterCancelModal.isSubmitting) return;
    const { session, table, reason } = waiterCancelModal;
    const isDelivery = table.id.startsWith('delivery-') || session?.type === 'delivery' || session?.type === 'pickup';
    const waiterName = currentUser?.name || localStorage.getItem('demo_user_name') || 'Mesero';

    setWaiterCancelModal(prev => (prev ? { ...prev, isSubmitting: true } : null));
    try {
      const accs = session.accounts || [{ id: 'default', name: 'Cuenta 1', status: 'active' }];
      const accIds = accs.map((a: any) => a.id || 'default');
      const targetLabel = isDelivery
        ? `Pedido #${session.orderNumber || session.id.slice(0, 6)} (${session.customerName || 'Cliente'})`
        : formatTableLabel(table.number);

      await inventoryService.restoreSessionOrdersAndInventory(
        session.id,
        accIds,
        `Anulación POS: ${targetLabel}${reason.trim() ? ` · ${reason.trim()}` : ''}`
      );

      await updateDoc(doc(db, 'sessions', session.id), {
        status: 'cancelled',
        paymentStatus: 'voided',
        cancelledAt: new Date().toISOString(),
        cancelledBy: waiterName,
        cancelReason: reason.trim() || 'Anulación desde POS'
      });

      if (!isDelivery) {
        const ghostSessions = activeSessions.filter(
          s => s.tableId === session.tableId && s.id !== session.id
        );
        for (const ghost of ghostSessions) {
          await updateDoc(doc(db, 'sessions', ghost.id), {
            status: 'cancelled',
            paymentStatus: 'voided'
          }).catch(console.error);
        }

        const matchingTables = tables.filter(
          t => t.id === table.id || String(t.number) === String(table.number)
        );
        for (const mt of matchingTables) {
          await updateDoc(doc(db, 'tables', mt.id), { status: 'free' }).catch(console.error);
        }
        await updateDoc(doc(db, 'tables', table.id), { status: 'free' }).catch(() => {});
      }

      await logAction(
        'order',
        waiterName,
        isDelivery ? 'Anuló pedido delivery/pickup' : 'Anuló comanda y liberó mesa',
        `${targetLabel}${reason.trim() ? ` — Motivo: ${reason.trim()}` : ''}`
      );

      playSuccessSound();
      setWaiterCancelModal(null);
      setSelectedTable(null);
      setActiveTab('menu');
      showWaiterToast(
        isDelivery
          ? 'Pedido anulado y stock restaurado.'
          : `${formatTableLabel(table.number)} liberada y stock restaurado.`,
        'success'
      );
    } catch (err) {
      console.error('Error cancelling POS order/table:', err);
      playErrorSound();
      setWaiterCancelModal(prev => (prev ? { ...prev, isSubmitting: false } : null));
      showWaiterToast('No se pudo completar la anulación. Intenta nuevamente.', 'error');
    }
  };

  React.useEffect(() => {
    if (!selectedTable) return;
    const session = getSessionForTable(selectedTable.id);
    if (!session) {
      setActiveOrders([]);
      return;
    }

    const unsub = onSnapshot(collection(db, 'sessions', session.id, 'accounts', activeAccountId, 'orders'), (snap) => {
      setActiveOrders(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    });

    return () => unsub();
  }, [selectedTable, activeSessions, activeAccountId]);

  // Sync active account when table changes
  React.useEffect(() => {
    if (!selectedTable) {
      setActiveAccountId('default');
      return;
    }
    const session = getSessionForTable(selectedTable.id);
    if (!session) {
      setActiveAccountId('default');
      return;
    }
    const accounts = session.accounts || [{ id: 'default', name: 'Cuenta 1', status: 'active' }];
    const activeAccs = accounts.filter((a: any) => a.status !== 'paid');
    
    // Only reset if current activeAccountId doesn't belong to this session's accounts at all
    const belongsToSession = accounts.some((a: any) => a.id === activeAccountId);
    if (!belongsToSession && activeAccs.length > 0) {
      setActiveAccountId(activeAccs[0].id);
    }
  }, [selectedTable]);

  const DEFAULT_DELIVERY_ZONES = React.useMemo(() => [
    { id: 'zone_casco_urbano', name: 'Casco Urbano / Centro', priceUSD: 2.00, coveredAreas: 'Centro, Av. Principal, Plaza Bolivar', estimatedTime: '20-30 min' },
    { id: 'zone_norte_este', name: 'Zona Norte / Este', priceUSD: 3.50, coveredAreas: 'El Bosque, Las Chimeneas, Trigal', estimatedTime: '30-40 min' },
    { id: 'zone_periferica', name: 'Zona Periférica / Lejana', priceUSD: 5.00, coveredAreas: 'Naguanagua, San Diego, Zonas Industriales', estimatedTime: '45-60 min' }
  ], []);

  const deliveryZones = React.useMemo(() => {
    if (settings?.deliveryZones && settings.deliveryZones.length > 0) {
      return settings.deliveryZones;
    }
    return DEFAULT_DELIVERY_ZONES;
  }, [settings?.deliveryZones, DEFAULT_DELIVERY_ZONES]);

  const [isOpeningTable, setIsOpeningTable] = useState<Table | null>(null);
  const [firstAccountName, setFirstAccountName] = useState('');
  const [openingGuestCount, setOpeningGuestCount] = useState<number>(2);
  const [tableOpenClientMode, setTableOpenClientMode] = useState<'manual' | 'crm'>('manual');
  const [tableCrmSearch, setTableCrmSearch] = useState('');
  const [selectedTableCrmClient, setSelectedTableCrmClient] = useState<any | null>(null);
  const [isSubmittingStartSession, setIsSubmittingStartSession] = useState(false);
  const [isCreatingDelivery, setIsCreatingDelivery] = useState(false);
  const [isSubmittingDelivery, setIsSubmittingDelivery] = useState(false);
  const [isSendingOrder, setIsSendingOrder] = useState(false);
  const [deliveryName, setDeliveryName] = useState('');
  const [deliveryType, setDeliveryType] = useState<'delivery' | 'pickup'>('delivery');
  const [selectedZoneId, setSelectedZoneId] = useState<string>('zone_casco_urbano');
  const [deliveryReference, setDeliveryReference] = useState('');
  const [deliveryWhatsappLocation, setDeliveryWhatsappLocation] = useState('');
  const [deliveryPhone, setDeliveryPhone] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [deliveryPaymentMethod, setDeliveryPaymentMethod] = useState('Efectivo');
  const [deliveryPaymentReference, setDeliveryPaymentReference] = useState('');
  const [deliveryReceiptImage, setDeliveryReceiptImage] = useState<string | null>(null);

  // Delivery CRM & Creation states
  const [deliveryClientMode, setDeliveryClientMode] = useState<'crm' | 'new'>('crm');
  const [crmClientSearch, setCrmClientSearch] = useState('');
  const [selectedDeliveryCrmClient, setSelectedDeliveryCrmClient] = useState<any | null>(null);
  const [saveNewClientToCrm, setSaveNewClientToCrm] = useState(true);
  const [deliveryPaymentChoice, setDeliveryPaymentChoice] = useState<'on_delivery' | 'preset'>('on_delivery');

  const filteredTableCrmClients = useMemo(() => {
    const q = tableCrmSearch.toLowerCase().trim();
    if (!q) return (clients || []).slice(0, 12);
    return (clients || []).filter(c => {
      const matchName = c.name?.toLowerCase().includes(q);
      const matchPhone = c.phone?.toLowerCase().includes(q);
      const matchCedula = c.cedula?.toString().toLowerCase().includes(q);
      return matchName || matchPhone || matchCedula;
    }).slice(0, 18);
  }, [clients, tableCrmSearch]);

  const matchingManualCrmClients = useMemo(() => {
    const q = firstAccountName.toLowerCase().trim();
    if (q.length < 2 || selectedTableCrmClient) return [];
    return (clients || []).filter(c => {
      const matchName = c.name?.toLowerCase().includes(q);
      const matchPhone = c.phone?.toLowerCase().includes(q);
      const matchCedula = c.cedula?.toString().toLowerCase().includes(q);
      return matchName || matchPhone || matchCedula;
    }).slice(0, 4);
  }, [clients, firstAccountName, selectedTableCrmClient]);

  const filteredCrmClients = useMemo(() => {
    if (!crmClientSearch.trim()) {
      return (clients || []).slice(0, 10);
    }
    const q = crmClientSearch.toLowerCase().trim();
    return (clients || []).filter(c => {
      const matchName = c.name?.toLowerCase().includes(q);
      const matchPhone = c.phone?.toLowerCase().includes(q);
      const matchCedula = c.cedula?.toString().toLowerCase().includes(q);
      const matchAddress = c.address?.toLowerCase().includes(q);
      return matchName || matchPhone || matchCedula || matchAddress;
    }).slice(0, 15);
  }, [clients, crmClientSearch]);

  const handleSelectDeliveryClient = (c: any) => {
    setSelectedDeliveryCrmClient(c);
    setDeliveryName(c.name || '');
    setDeliveryPhone(c.phone || '');
    if (c.address) {
      setDeliveryAddress(c.address);
    }
  };

  const handleClearSelectedDeliveryClient = () => {
    setSelectedDeliveryCrmClient(null);
    setDeliveryName('');
    setDeliveryPhone('');
    setDeliveryAddress('');
    setCrmClientSearch('');
  };

  // Editing delivery states
  const [isEditingDeliveryInfo, setIsEditingDeliveryInfo] = useState<any | null>(null);
  const [editCustomerName, setEditCustomerName] = useState('');
  const [editDeliveryType, setEditDeliveryType] = useState<'delivery' | 'pickup'>('delivery');
  const [editSelectedZoneId, setEditSelectedZoneId] = useState<string>('zone_casco_urbano');
  const [editDeliveryReference, setEditDeliveryReference] = useState('');
  const [editWhatsappLocation, setEditWhatsappLocation] = useState('');
  const [editCustomerPhone, setEditCustomerPhone] = useState('');
  const [editCustomerAddress, setEditCustomerAddress] = useState('');
  const [editPaymentMethod, setEditPaymentMethod] = useState('Efectivo');
  const [editPaymentReference, setEditPaymentReference] = useState('');
  const [editDeliveryReceiptImage, setEditDeliveryReceiptImage] = useState<string | null>(null);
  const [viewingReceiptModal, setViewingReceiptModal] = useState<string | null>(null);
  const [isDeliveryInfoCollapsed, setIsDeliveryInfoCollapsed] = useState(false);

  const renderPaymentAccountDetails = (method: string) => {
    if (method === 'Pago Móvil') {
      return (
        <div className="p-3 bg-indigo-50/90 border border-indigo-100 rounded-2xl text-xs text-indigo-950 space-y-1 my-2">
          <div className="flex items-center gap-1.5 font-bold text-indigo-900">
            <Info size={14} className="text-indigo-600 shrink-0" /> Datos de Pago Móvil del Local:
          </div>
          <div className="text-[11px] pl-5 space-y-0.5">
            <div>Banco: <strong className="text-indigo-700">{settings?.pagoMovilBanco || 'Banesco'}</strong></div>
            <div>Teléfono: <strong className="text-indigo-700">{settings?.pagoMovilPhone || '0412-1234567'}</strong></div>
            <div>Cédula / RIF: <strong className="text-indigo-700">{settings?.pagoMovilId || 'V-12345678'}</strong></div>
          </div>
        </div>
      );
    }
    if (method === 'Zelle') {
      return (
        <div className="p-3 bg-indigo-50/90 border border-indigo-100 rounded-2xl text-xs text-indigo-950 space-y-1 my-2">
          <div className="flex items-center gap-1.5 font-bold text-indigo-900">
            <Info size={14} className="text-indigo-600 shrink-0" /> Datos de Zelle del Local:
          </div>
          <div className="text-[11px] pl-5 space-y-0.5">
            <div>Correo Zelle: <strong className="text-indigo-700">{settings?.zelleEmail || 'pagos@bistroflow.com'}</strong></div>
            <div>Beneficiario: <strong className="text-indigo-700">{settings?.zelleName || 'BistroFlow SL'}</strong></div>
          </div>
        </div>
      );
    }
    if (method === 'Transferencia') {
      return (
        <div className="p-3 bg-indigo-50/90 border border-indigo-100 rounded-2xl text-xs text-indigo-950 space-y-1 my-2">
          <div className="flex items-center gap-1.5 font-bold text-indigo-900">
            <Info size={14} className="text-indigo-600 shrink-0" /> Datos de Transferencia Bancaria del Local:
          </div>
          <div className="text-[11px] pl-5 space-y-0.5">
            <div>Banco: <strong className="text-indigo-700">{settings?.pagoMovilBanco || 'Banesco'}</strong></div>
            <div>Cuenta / Teléfono: <strong className="text-indigo-700">{settings?.pagoMovilPhone || '0412-1234567'}</strong></div>
            <div>RIF / Titular: <strong className="text-indigo-700">{settings?.pagoMovilId || 'V-12345678'}</strong></div>
          </div>
        </div>
      );
    }
    return null;
  };

  const createDelivery = async () => {
    if (isSubmittingDelivery) return;
    if (!deliveryName.trim()) {
      alert('Por favor ingresa o selecciona el nombre del cliente.');
      return;
    }

    setIsSubmittingDelivery(true);
    if (!activeShift) {
      playErrorSound();
      alert('⚠️ Caja Cerrada: No hay un turno de caja abierto por el cajero aún. Solicita al cajero que abra la caja para poder tomar pedidos.');
      setIsSubmittingDelivery(false);
      return;
    }
    try {
      const activeZone = deliveryZones.find(z => z.id === selectedZoneId) || deliveryZones[0];
      const isDeliveryMode = deliveryType === 'delivery';
      const fee = isDeliveryMode ? (activeZone?.priceUSD || 0) : 0;

      // If user opted to register a new client into CRM
      let savedClientId = selectedDeliveryCrmClient?.id || null;
      if (!selectedDeliveryCrmClient && saveNewClientToCrm && deliveryName.trim()) {
        try {
          const newDocRef = await addDoc(collection(db, 'clients'), {
            name: deliveryName.trim(),
            phone: deliveryPhone.trim(),
            address: isDeliveryMode ? deliveryAddress.trim() : '',
            createdAt: new Date().toISOString(),
            sentiment: 'happy',
            notes: 'Registrado desde Pedido Express / Delivery',
            totalOrders: 1,
            totalSpent: fee
          });
          savedClientId = newDocRef.id;
        } catch (e) {
          console.error("Error guardando cliente en CRM:", e);
        }
      }

      const docRef = await addDoc(collection(db, 'sessions'), {
        tableId: 'delivery',
        type: 'delivery',
        clientId: savedClientId,
        customerName: deliveryName.trim(),
        deliveryType: deliveryType,
        customerPhone: deliveryPhone.trim(),
        customerAddress: isDeliveryMode ? (deliveryAddress.trim() || 'Dirección por confirmar') : 'Retiro en Local (Pick Up)',
        deliveryZoneId: isDeliveryMode ? (activeZone?.id || '') : '',
        deliveryZoneName: isDeliveryMode ? (activeZone?.name || '') : '',
        deliveryFee: fee,
        deliveryReference: isDeliveryMode ? deliveryReference.trim() : '',
        whatsappLocation: isDeliveryMode ? deliveryWhatsappLocation.trim() : '',
        paymentMethod: deliveryPaymentChoice === 'preset' ? deliveryPaymentMethod : 'Por Cobrar',
        paymentReference: deliveryPaymentChoice === 'preset' ? deliveryPaymentReference.trim() : '',
        paymentReceiptImage: (deliveryPaymentChoice === 'preset' && deliveryPaymentMethod !== 'Efectivo') ? deliveryReceiptImage : null,
        paymentStatus: 'pending',
        orderNumber: Math.floor(1000 + Math.random() * 9000),
        startTime: new Date().toISOString(),
        status: 'active',
        totalAmount: fee,
        accounts: [{ id: 'default', name: deliveryName.trim(), status: 'active' }],
        waiterId: currentUser?.employeeId || localStorage.getItem('demo_employee_id') || 'fallback-waiter',
        waiterName: currentUser?.name || localStorage.getItem('demo_user_name') || 'Mesero',
        createdBy: currentUser?.employeeId || localStorage.getItem('demo_employee_id') || 'fallback-waiter'
      });
      
      const waiterName = currentUser?.name || localStorage.getItem('demo_user_name') || 'Mesero';
      await logAction('order', waiterName, 'Creó pedido express / delivery', `Para: ${deliveryName.trim()} | Tipo: ${deliveryType === 'delivery' ? 'Delivery' : 'Pick Up'} | Envío: ${formatPrice(fee)} ${activeCurrency}`);

      // Instantly open the order comanda so they can load dishes & beverages!
      setSelectedTable({ id: 'delivery-' + docRef.id, number: deliveryName.trim(), capacity: 1, status: 'occupied' });
      setActiveAccountId('default');
      setIsCreatingDelivery(false);
      setDeliveryName('');
      setDeliveryPhone('');
      setDeliveryAddress('');
      setDeliveryReference('');
      setDeliveryWhatsappLocation('');
      setDeliveryPaymentMethod('Efectivo');
      setDeliveryPaymentReference('');
      setDeliveryReceiptImage(null);
      setSelectedDeliveryCrmClient(null);
      setCrmClientSearch('');
      setDeliveryPaymentChoice('on_delivery');
    } catch (err) {
      console.error(err);
      alert('Error creando el pedido: ' + (err as Error).message);
    } finally {
      setIsSubmittingDelivery(false);
    }
  };

  const startSession = async (table: Table) => {
    if (isSubmittingStartSession) return;
    const effectiveCustomerName = (selectedTableCrmClient?.name || firstAccountName).trim();
    if (!effectiveCustomerName) return;

    if (!activeShift) {
      playErrorSound();
      alert('⚠️ Caja Cerrada: No hay un turno de caja abierto por el cajero aún. Solicita al cajero que abra la caja antes de abrir mesas y comendar.');
      return;
    }
    
    // Prevent duplicate sessions
    if (activeSessions.some(s => s.tableId === table.id)) {
      alert('Ya existe una sesión activa para esta mesa.');
      setIsOpeningTable(null);
      setFirstAccountName('');
      setSelectedTableCrmClient(null);
      setTableCrmSearch('');
      setTableOpenClientMode('manual');
      return;
    }

    setIsSubmittingStartSession(true);
    try {
      const linkedClient = selectedTableCrmClient;
      const safeGuestCount = Math.max(1, Math.min(50, Math.round(Number(openingGuestCount) || 1)));
      await addDoc(collection(db, 'sessions'), {
        tableId: table.id,
        tableNumber: table.number,
        startTime: new Date().toISOString(),
        status: 'active',
        totalAmount: 0,
        guestCount: safeGuestCount,
        customerName: effectiveCustomerName,
        ...(linkedClient ? {
          clientId: linkedClient.id,
          customerPhone: linkedClient.phone || '',
          customerCedula: linkedClient.cedula || '',
          customerAddress: linkedClient.address || ''
        } : {}),
        accounts: [{
          id: 'default',
          name: effectiveCustomerName,
          status: 'active',
          ...(linkedClient ? { clientId: linkedClient.id } : {})
        }],
        waiterId: currentUser?.employeeId || localStorage.getItem('demo_employee_id') || 'fallback-waiter',
        waiterName: currentUser?.name || localStorage.getItem('demo_user_name') || 'Mesero',
        createdBy: currentUser?.employeeId || localStorage.getItem('demo_employee_id') || 'fallback-waiter'
      });
      await updateDoc(doc(db, 'tables', table.id), { status: 'occupied' });
      
      const waiterName = currentUser?.name || localStorage.getItem('demo_user_name') || 'Mesero';
      await logAction(
        'order',
        waiterName,
        'Abrió la mesa',
        `${formatTableLabel(table.number)} para ${effectiveCustomerName} (${safeGuestCount} pers.)${linkedClient ? ' (Cliente CRM)' : ''}`
      );

      // Select the table instantly so the UI switches to Menu automatically
      setSelectedTable({ ...table, status: 'occupied' });
      setActiveAccountId('default'); // reset account when starting new table
      setIsOpeningTable(null);
      setFirstAccountName('');
      setOpeningGuestCount(2);
      setSelectedTableCrmClient(null);
      setTableCrmSearch('');
      setTableOpenClientMode('manual');
    } catch (err) {
      console.error(err);
      alert('Error al abrir la mesa');
    } finally {
      setIsSubmittingStartSession(false);
    }
  };

  // Advanced POS state extensions: Course, Seat, Auto-86
  const [selectedCourse, setSelectedCourse] = useState<CourseType>('main');
  const [selectedCourseStatus, setSelectedCourseStatus] = useState<CourseStatus>('fired');
  const [selectedSeatNumber, setSelectedSeatNumber] = useState<number>(1);

  const getCartEntryPrice = (entry: {
    item: MenuItem;
    selectedExtras?: ExtraOption[];
    selectedVariant?: MenuItemVariant;
    selectedCustomOptions?: SelectedCustomOption[];
  }) => {
    const basePrice = entry.selectedVariant ? entry.selectedVariant.price : entry.item.price;
    const extrasTotal = (entry.selectedExtras || []).reduce((sum, ext) => sum + ext.price, 0);
    const customTotal = (entry.selectedCustomOptions || []).reduce((sum, opt) => sum + (Number(opt.price) || 0), 0);
    return basePrice + extrasTotal + customTotal;
  };

  const addToCart = (
    item: MenuItem, 
    qty: number = 1, 
    note: string = '', 
    excludedIngredientIds: string[] = [],
    course: CourseType = 'main',
    courseStatus: CourseStatus = 'fired',
    seatNumber: number = 1,
    selectedExtras: ExtraOption[] = [],
    variant?: MenuItemVariant | null,
    selectedCustomOptions: SelectedCustomOption[] = []
  ) => {
    playClickSound();
    setCart(prev => {
      const existing = prev.find(i => 
        i.item.id === item.id && 
        (i.note || '') === note && 
        i.course === course &&
        i.courseStatus === courseStatus &&
        i.seatNumber === seatNumber &&
        (i.selectedVariant?.id || null) === (variant?.id || null) &&
        JSON.stringify(i.excludedIngredientIds || []) === JSON.stringify(excludedIngredientIds) &&
        JSON.stringify(i.selectedExtras || []) === JSON.stringify(selectedExtras) &&
        JSON.stringify(i.selectedCustomOptions || []) === JSON.stringify(selectedCustomOptions)
      );
      if (existing) {
        return prev.map(i => 
          (i.item.id === item.id && 
           (i.note || '') === note && 
           i.course === course &&
           i.courseStatus === courseStatus &&
           i.seatNumber === seatNumber &&
           (i.selectedVariant?.id || null) === (variant?.id || null) &&
           JSON.stringify(i.excludedIngredientIds || []) === JSON.stringify(excludedIngredientIds) &&
           JSON.stringify(i.selectedExtras || []) === JSON.stringify(selectedExtras) &&
           JSON.stringify(i.selectedCustomOptions || []) === JSON.stringify(selectedCustomOptions))
            ? { ...i, qty: i.qty + qty }
            : i
        );
      }
      return [...prev, { item, qty, note, excludedIngredientIds, course, courseStatus, seatNumber, selectedExtras, selectedVariant: variant || undefined, selectedCustomOptions }];
    });
  };

  const sendOrder = async () => {
    if (isSendingOrder || !selectedTable || cart.length === 0) return;
    if (!activeShift) {
      playErrorSound();
      alert('⚠️ Caja Cerrada: No hay un turno de caja abierto por el cajero aún. Solicita al cajero que abra la caja en Control de Caja para poder enviar comandas.');
      return;
    }
    const session = getSessionForTable(selectedTable.id);
    if (!session) return;

    setIsSendingOrder(true);
    try {
      const accountId = activeAccountId;
      const ordersRef = collection(db, 'sessions', session.id, 'accounts', accountId, 'orders');
      const batchId = Date.now().toString();
      const itemNames = cart.map(c => c.qty + 'x ' + c.item.name).join(', ');
      const waiterName = currentUser?.name || localStorage.getItem('demo_user_name') || 'Mesero';
      await logAction('order', waiterName, 'Envió un pedido a cocina', `${formatTableLabel(selectedTable.number)}: ${itemNames}`);

      const isDirectPrint = (settings as any)?.kitchenMode === 'direct_print' || localStorage.getItem('kitchenMode') === 'direct_print';
      const initialStatus = isDirectPrint ? 'enviado' : 'pending';
      let addedAmount = 0;
      const printedItems: KitchenTicketItem[] = [];

      for (const entry of cart) {
        const itemPrice = getCartEntryPrice(entry);
        addedAmount += itemPrice * entry.qty;

        const excludedNames = (entry.excludedIngredientIds || []).map(id => {
          const ing = ingredients.find(i => i.id === id);
          return ing ? ing.name : id;
        });

        const displayItemName = entry.selectedVariant 
          ? `${entry.item.name} (${entry.selectedVariant.name})`
          : entry.item.name;

        printedItems.push({
          itemName: entry.item.name,
          variantName: entry.selectedVariant?.name,
          quantity: entry.qty,
          note: entry.note || '',
          course: entry.course || entry.item.course || 'main',
          seatNumber: entry.seatNumber || 1,
          excludedIngredients: excludedNames,
          extras: entry.selectedExtras || [],
          customOptions: (entry.selectedCustomOptions || []).map(co => ({
            groupName: co.groupName,
            name: co.name
          }))
        });

        let deductedNow = false;
        if (isDirectPrint) {
          try {
            await inventoryService.deductIngredients(
              entry.item.id,
              entry.qty,
              entry.excludedIngredientIds || [],
              entry.selectedExtras || [],
              entry.selectedVariant?.id,
              entry.selectedCustomOptions || [],
              { source: 'POS', sessionId: session.id, itemName: entry.item.name }
            );
            deductedNow = true;
          } catch (invErr) {
            console.warn('Direct print inventory deduction warning:', invErr);
          }
        }

        await addDoc(ordersRef, {
          menuItemId: entry.item.id,
          itemName: displayItemName,
          rawItemName: entry.item.name,
          variantId: entry.selectedVariant?.id || null,
          variantName: entry.selectedVariant?.name || null,
          variantPrice: entry.selectedVariant?.price || null,
          price: itemPrice,
          quantity: entry.qty,
          status: initialStatus,
          inventoryDeducted: deductedNow,
          timestamp: new Date().toISOString(),
          note: entry.note || '',
          course: entry.course || entry.item.course || 'main',
          courseStatus: entry.courseStatus || 'fired',
          seatNumber: entry.seatNumber || 1,
          excludedIngredientIds: entry.excludedIngredientIds || [],
          extras: entry.selectedExtras || [],
          customOptions: entry.selectedCustomOptions || [],
          batchId,
          tableName: selectedTable.id.startsWith('delivery-') ? `LLEVAR: ${selectedTable.number}` : `MESA ${selectedTable.number}`,
          waiterName: currentUser?.name || localStorage.getItem('demo_user_name') || 'Mesero'
        });
      }

      // Auto-print thermal ticket if direct print mode or autoPrint is enabled
      if ((settings as any)?.kitchenMode === 'direct_print' || (settings as any)?.autoPrintKitchenTicket !== false) {
        printKitchenTicket({
          tableName: selectedTable.id.startsWith('delivery-') ? `LLEVAR: ${selectedTable.number}` : `MESA ${selectedTable.number}`,
          waiterName: currentUser?.name || localStorage.getItem('demo_user_name') || 'Mesero',
          timestamp: new Date().toISOString(),
          items: printedItems,
          paperWidth: (settings as any)?.kitchenPaperWidth || '80mm',
          restaurantName: settings?.restaurantName || 'BistroFlow'
        });
      }

      // Keep session totalAmount synced in Firestore
      await updateDoc(doc(db, 'sessions', session.id), {
        totalAmount: (session.totalAmount || 0) + addedAmount
      }).catch(console.error);

      setCart([]);
      setSelectedTable(null);
      playSuccessSound();
    } catch (err) {
      console.error(err);
      playErrorSound();
    } finally {
      setIsSendingOrder(false);
    }
  };

  const handlePrintKitchenTicketForSession = () => {
    if (!selectedTable || activeOrders.length === 0) return;

    const formattedItems: KitchenTicketItem[] = activeOrders.map(o => {
      const excludedNames = (o.excludedIngredientIds || []).map((id: string) => {
        const ing = ingredients.find(i => i.id === id);
        return ing ? ing.name : id;
      });

      return {
        itemName: o.rawItemName || o.itemName,
        variantName: o.variantName || undefined,
        quantity: o.quantity || 1,
        note: o.note || '',
        course: o.course,
        seatNumber: o.seatNumber,
        excludedIngredients: excludedNames,
        extras: o.extras || [],
        customOptions: Array.isArray(o.customOptions)
          ? o.customOptions.map((co: any) => ({ groupName: co.groupName, name: co.name }))
          : undefined
      };
    });

    printKitchenTicket({
      tableName: selectedTable.id.startsWith('delivery-') ? `LLEVAR: ${selectedTable.number}` : `MESA ${selectedTable.number}`,
      waiterName: currentUser?.name || localStorage.getItem('demo_user_name') || 'Mesero',
      timestamp: new Date().toISOString(),
      items: formattedItems,
      paperWidth: (settings as any)?.kitchenPaperWidth || '80mm',
      restaurantName: settings?.restaurantName || 'BistroFlow'
    });
  };

  const [isPaying, setIsPaying] = useState(false);
  const [isAddingAccount, setIsAddingAccount] = useState(false);
  const [newAccountName, setNewAccountName] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('pago_movil');
  const [paymentRef, setPaymentRef] = useState('');

  const availablePaymentMethods = useMemo(() => {
    const rawList: PaymentMethodItem[] = (settings?.paymentMethodsList && Array.isArray(settings.paymentMethodsList) && settings.paymentMethodsList.length > 0)
      ? settings.paymentMethodsList
      : DEFAULT_PAYMENT_METHODS;
    const list: PaymentMethodItem[] = rawList.some(m => m.id === 'credito')
      ? rawList
      : [
          ...rawList,
          { id: 'credito', name: 'Crédito / Fiado', currency: 'USD', enabled: true, requiresReference: false, type: 'credito' }
        ];

    const isCreditActive = settings?.creditEnabled !== false;

    return list.filter(m => {
      if (!m.enabled) return false;
      if (m.id === 'credito' && !isCreditActive) return false;
      return true;
    });
  }, [settings?.paymentMethodsList, settings?.creditEnabled]);

  useEffect(() => {
    if (paymentMethod === 'credito' && settings?.creditEnabled === false) {
      const fallback = availablePaymentMethods[0]?.id || 'pago_movil';
      setPaymentMethod(fallback);
    }
  }, [settings?.creditEnabled, availablePaymentMethods, paymentMethod]);
  const [paymentCurrency, setPaymentCurrency] = useState('Bs');
  const [mixedPayments, setMixedPayments] = useState<{ id: string, method: string, amountUSD: number, currency: string, reference: string, receiptImage: string | null }[]>([]);
  const [currentMixtoCurrency, setCurrentMixtoCurrency] = useState('Bs');
  const [currentMixedAmount, setCurrentMixedAmount] = useState('');
  const [includeTip, setIncludeTip] = useState(true);
  const [includeIgtf, setIncludeIgtf] = useState(true);

  // Divisa / Cash Calculator & Treasury Traceability State
  const [cashReceivedUSD, setCashReceivedUSD] = useState<number>(0);
  const [cashReceivedBs, setCashReceivedBs] = useState<string>('');
  const [cashReceivedCOP, setCashReceivedCOP] = useState<string>('');
  const [changeCurrency, setChangeCurrency] = useState<ChangeCurrency>('USD');
  const [changeMethod, setChangeMethod] = useState<ChangeMethod>('efectivo_usd');
  const [vueltoPhone, setVueltoPhone] = useState('');
  const [vueltoBank, setVueltoBank] = useState(settings?.pagoMovilBanco || 'Banesco');
  const [vueltoIdNumber, setVueltoIdNumber] = useState('');
  const [vueltoRef, setVueltoRef] = useState('');
  const [receivedFinanceAccountId, setReceivedFinanceAccountId] = useState<string>('');
  const [changeFinanceAccountId, setChangeFinanceAccountId] = useState<string>('');
  const [changePaymentMethodId, setChangePaymentMethodId] = useState<string>('');
  const [changePaymentMethodName, setChangePaymentMethodName] = useState<string>('');
  const [useClientAbono, setUseClientAbono] = useState<boolean>(false);
  const [appliedAbonoInput, setAppliedAbonoInput] = useState<string>('');

  const activeFinanceAccounts = useMemo(
    () => (financeAccounts || []).filter(a => a.isActive !== false),
    [financeAccounts]
  );

  const selectedPaymentMethodObj = useMemo(
    () => availablePaymentMethods.find(m => m.id === paymentMethod),
    [availablePaymentMethods, paymentMethod]
  );

  const candidateReceivingAccounts = useMemo(
    () => findAccountsForMethod(activeFinanceAccounts, paymentMethod, selectedPaymentMethodObj),
    [activeFinanceAccounts, paymentMethod, selectedPaymentMethodObj]
  );

  useEffect(() => {
    if (paymentMethod === 'credito' || paymentMethod === 'mixto') {
      setReceivedFinanceAccountId('');
      return;
    }
    const stillValid = activeFinanceAccounts.some(a => a.id === receivedFinanceAccountId);
    const matchesMethod = candidateReceivingAccounts.some(a => a.id === receivedFinanceAccountId);
    if (!stillValid || (!matchesMethod && candidateReceivingAccounts.length > 0)) {
      setReceivedFinanceAccountId(candidateReceivingAccounts[0]?.id || activeFinanceAccounts[0]?.id || '');
    }
  }, [paymentMethod, candidateReceivingAccounts, activeFinanceAccounts, receivedFinanceAccountId]);

  // Waiter Coupon / Marketing Discount State
  const [appliedWaiterCoupon, setAppliedWaiterCoupon] = useState<Coupon | null>(null);
  const [waiterCouponCode, setWaiterCouponCode] = useState('');
  const [waiterCouponError, setWaiterCouponError] = useState<string | null>(null);

  const servicePercent = settings?.serviceChargePercent || 10;

  // Itemized Split & Partial Payment States
  const [isPartialModalOpen, setIsPartialModalOpen] = useState(false);
  const [partialItemQuantities, setPartialItemQuantities] = useState<{ [orderId: string]: number }>({});
  const [partialPayerName, setPartialPayerName] = useState('');
  const [isProcessingPartialPayment, setIsProcessingPartialPayment] = useState(false);
  const [partialPaymentStep, setPartialPaymentStep] = useState<'select' | 'pay'>('select');

  const initPartialModal = () => {
    const initialQtyMap: { [orderId: string]: number } = {};
    activeOrders.forEach(o => {
      initialQtyMap[o.id] = 0;
    });
    setPartialItemQuantities(initialQtyMap);
    const currentSess = selectedTable ? getSessionForTable(selectedTable.id) : null;
    if (currentSess?.clientId) {
      const linked = clients.find(c => c.id === currentSess.clientId);
      setSelectedClientIdForCredit(currentSess.clientId);
      setCreditName(linked?.name || currentSess.customerName || '');
      setCreditPhone(linked?.phone || currentSess.customerPhone || '');
      setCreditId(linked?.cedula || currentSess.customerCedula || '');
      setPartialPayerName(linked?.name || currentSess.customerName || '');
    } else {
      setPartialPayerName('');
    }
    setPartialPaymentStep('select');
    setIsPartialModalOpen(true);
  };

  const partialSubtotal = activeOrders.reduce((sum, order) => {
    const qty = partialItemQuantities[order.id] || 0;
    return sum + (order.price || 0) * qty;
  }, 0);

  const partialTip = includeTip ? partialSubtotal * (servicePercent / 100) : 0;
  const partialTotal = partialSubtotal + partialTip;
  const partialTotalSelectedItems = Object.values(partialItemQuantities).reduce((a: number, b: number) => a + b, 0);

  const handleMoveSelectedToNewPerson = async () => {
    if (!selectedTable || partialTotalSelectedItems === 0) return;
    const personName = partialPayerName.trim() || `Persona ${Date.now().toString().slice(-4)}`;
    const session = getSessionForTable(selectedTable.id);
    if (!session) return;

    try {
      const newAccId = `acc_${Date.now()}`;
      const currentAccounts = session.accounts || [{ id: 'default', name: 'Cuenta 1', status: 'active' }];
      const updatedAccounts = [...currentAccounts, { id: newAccId, name: personName, status: 'active' }];

      await updateDoc(doc(db, 'sessions', session.id), { accounts: updatedAccounts });

      for (const order of activeOrders) {
        const qtyToMove = partialItemQuantities[order.id] || 0;
        if (qtyToMove <= 0) continue;

        const currentOrderRef = doc(db, 'sessions', session.id, 'accounts', activeAccountId, 'orders', order.id);
        const newAccOrdersRef = collection(db, 'sessions', session.id, 'accounts', newAccId, 'orders');

        const cleanOrderData = {
          menuItemId: order.menuItemId || '',
          itemName: order.itemName || '',
          price: order.price || 0,
          quantity: qtyToMove,
          status: order.status || 'pending',
          timestamp: order.timestamp || new Date().toISOString(),
          note: order.note || '',
          course: order.course || 'main',
          courseStatus: order.courseStatus || 'fired',
          seatNumber: order.seatNumber || 1,
          excludedIngredientIds: order.excludedIngredientIds || [],
          extras: order.extras || [],
          batchId: order.batchId || '',
          tableName: order.tableName || '',
          waiterName: order.waiterName || ''
        };

        if (qtyToMove >= order.quantity) {
          await addDoc(newAccOrdersRef, cleanOrderData);
          await deleteDoc(currentOrderRef);
        } else {
          await addDoc(newAccOrdersRef, cleanOrderData);
          await updateDoc(currentOrderRef, { quantity: order.quantity - qtyToMove });
        }
      }

      const waiterName = currentUser?.name || localStorage.getItem('demo_user_name') || 'Mesero';
      await logAction('order', waiterName, 'Separó consumo por persona', `${formatTableLabel(selectedTable.number)}: Se movieron ${partialTotalSelectedItems} ítems a la cuenta de ${personName}`);

      playSuccessSound();
      setIsPartialModalOpen(false);
      setActiveAccountId(newAccId);
      alert(`✅ ${partialTotalSelectedItems} ítems movidos a la cuenta de ${personName}.`);
    } catch (err) {
      console.error('Error moving selected items to new person:', err);
      playErrorSound();
    }
  };

  const handleProcessPartialPayment = async () => {
    if (!selectedTable || partialTotal <= 0) return;
    const session = getSessionForTable(selectedTable.id);
    if (!session) return;

    if (!activeShift) {
      playErrorSound();
      alert('Operación Bloqueada: No hay un turno de caja abierto en este momento. Es obligatorio que el Cajero o Administrador realice la Apertura de Caja antes de facturar o procesar pagos.');
      return;
    }

    const payerName = partialPayerName.trim() || 'Comensal';
    const selectedPartialMethodObj = availablePaymentMethods.find(m => m.id === paymentMethod);
    const partialIsCop = paymentCurrency === 'COP' || paymentMethod === 'pesos_cop' || selectedPartialMethodObj?.currency === 'COP' || selectedPartialMethodObj?.type === 'pesos_cop';
    const partialRequiresRef = selectedPartialMethodObj
      ? selectedPartialMethodObj.requiresReference
      : !['divisa', 'punto', 'credito', 'pesos_cop'].includes(paymentMethod);

    if (partialRequiresRef && paymentMethod !== 'credito') {
      if (!paymentRef.trim()) {
        alert('Por favor, ingresa el número de referencia del pago.');
        return;
      }
      if (!receiptImage) {
        alert('Es obligatorio subir la imagen o captura del comprobante de pago.');
        return;
      }
    }

    try {
      setIsProcessingPartialPayment(true);
      const waiterName = currentUser?.name || localStorage.getItem('demo_user_name') || 'Mesero';

      // 1. Deduct or delete paid quantities
      for (const order of activeOrders) {
        const paidQty = partialItemQuantities[order.id] || 0;
        if (paidQty <= 0) continue;

        const orderRef = doc(db, 'sessions', session.id, 'accounts', activeAccountId, 'orders', order.id);
        if (paidQty >= order.quantity) {
          await deleteDoc(orderRef);
        } else {
          await updateDoc(orderRef, { quantity: order.quantity - paidQty });
        }
      }

      // 2. Add transaction record with cash shift & finance account linkage
      const partialAmountCOP = partialIsCop ? Math.round(toCOP(partialTotal)) : undefined;
      const recAccObj = activeFinanceAccounts.find(a => a.id === receivedFinanceAccountId) || null;
      const chgAccObj = activeFinanceAccounts.find(a => a.id === changeFinanceAccountId) || null;
      const partialVuelto = (!partialRequiresRef && paymentMethod !== 'credito')
        ? buildVueltoDetails({
            paymentMethod,
            methodCurrency: selectedPartialMethodObj?.currency || paymentCurrency,
            totalUSD: partialTotal,
            cashReceivedUSD,
            cashReceivedBs: Number(cashReceivedBs) || 0,
            cashReceivedCOP: Number(cashReceivedCOP) || 0,
            changeCurrency,
            changeMethod,
            exchangeRate,
            copRate,
            receivedFinanceAccountId: recAccObj?.id,
            receivedFinanceAccountName: recAccObj?.name,
            changeFinanceAccountId: chgAccObj?.id,
            changeFinanceAccountName: chgAccObj?.name,
            changePaymentMethodId: changePaymentMethodId || undefined,
            changePaymentMethodName: changePaymentMethodName || undefined,
            abonoClientId: selectedClientIdForCredit || undefined,
            abonoClientName: creditName.trim() || undefined,
            vueltoPagoMovilDetails: (changeMethod === 'pago_movil_vuelto' || changeMethod === 'transferencia_vuelto' || changeMethod === 'custom_vuelto')
              ? { phone: vueltoPhone, bank: vueltoBank, idNumber: vueltoIdNumber, reference: vueltoRef }
              : null
          })
        : null;

      if (partialVuelto?.changeMethod === 'abono_cliente' && !selectedClientIdForCredit) {
        alert('Para acreditar el vuelto como Abono a Cuenta Cliente (CRM), selecciona un cliente del CRM primero.');
        setIsProcessingPartialPayment(false);
        return;
      }

      const partialTxRef = await addDoc(collection(db, 'transactions'), {
        sessionId: session.id,
        accountId: activeAccountId,
        shiftId: activeShift?.id || null,
        shiftName: activeShift?.shiftName || null,
        amount: partialTotal,
        amountCents: Math.round(partialTotal * 100),
        ...(normalizeMethodCode(paymentMethod) === 'efectivo_bs' ? { amountBs: Number((partialTotal * exchangeRate).toFixed(2)) } : {}),
        method: paymentMethod,
        currency: partialIsCop ? 'COP' : paymentCurrency,
        ...(partialIsCop ? { amountCOP: partialAmountCOP, copRateUsed: copRate } : {}),
        ...(recAccObj ? { receivedFinanceAccountId: recAccObj.id, receivedFinanceAccountName: recAccObj.name } : {}),
        ...(partialVuelto ? { ...partialVuelto } : {}),
        reference: paymentRef || null,
        timestamp: new Date().toISOString(),
        approvedBy: waiterName,
        clientId: selectedClientIdForCredit || null,
        clientName: payerName,
        isPartialPayment: true
      });

      if (partialVuelto) {
        await recordCrossCurrencyVuelto({
          txId: partialTxRef.id,
          sessionId: session.id,
          paymentMethod,
          totalUSD: partialTotal,
          vuelto: partialVuelto,
          shiftId: activeShift?.id || null,
          registeredBy: waiterName,
          tableOrClientLabel: `${formatTableLabel(selectedTable.number)} · ${payerName}`,
          activeCurrency
        });
      }

      // 3. Log action
      await logAction(
        'finance',
        waiterName,
        `Procesó pago parcial por consumo (${formatPrice(partialTotal)} ${activeCurrency})`,
        `${formatTableLabel(selectedTable.number)} - Cliente: ${payerName} - Método: ${paymentMethod.toUpperCase()}`
      );

      // 4. Check remaining orders across session accounts
      let remainingOrdersCount = 0;
      const currentAccounts = session.accounts || [{ id: 'default', name: 'Cuenta 1', status: 'active' }];
      for (const acc of currentAccounts) {
        const oSnap = await getDocs(collection(db, 'sessions', session.id, 'accounts', acc.id, 'orders'));
        remainingOrdersCount += oSnap.size;
      }

      if (remainingOrdersCount === 0) {
        const updatedAccounts = currentAccounts.map((a: any) => ({ ...a, status: 'paid' }));
        await updateDoc(doc(db, 'sessions', session.id), {
          status: 'completed',
          paymentStatus: 'validated',
          accounts: updatedAccounts,
          customerName: payerName || session.customerName || 'Cliente',
          totalAmount: partialTotal,
          payment: {
            method: paymentMethod,
            reference: paymentRef || 'EFECTIVO',
            currency: partialIsCop ? 'COP' : paymentCurrency,
            ...(partialIsCop ? { amountCOP: partialAmountCOP, copRateUsed: copRate } : {}),
            totalUSD: partialTotal,
            totalBs: partialTotal * exchangeRate,
            timestamp: new Date().toISOString(),
            approvedBy: waiterName
          }
        });
        if (session.tableId && session.tableId !== 'delivery' && !session.tableId.startsWith('delivery')) {
          await updateDoc(doc(db, 'tables', selectedTable.id), { status: 'free' });
        }
        setSelectedTable(null);
      }

      playSuccessSound();
      setIsPartialModalOpen(false);
      setReceiptImage(null);
      setPaymentRef('');
    } catch (err) {
      console.error('Error processing partial payment:', err);
      playErrorSound();
    } finally {
      setIsProcessingPartialPayment(false);
    }
  };

  // Sync full-screen view state across all active waiter panels (tables, deliveries, customization)
  React.useEffect(() => {
    const isAnyPanelOpen = !!selectedTable || isCreatingDelivery || !!isEditingDeliveryInfo || !!selectedItem;
    window.dispatchEvent(new CustomEvent('table_modal_state', { detail: { isOpen: isAnyPanelOpen } }));
  }, [selectedTable, isCreatingDelivery, isEditingDeliveryInfo, selectedItem]);

  // Credit registration states
  const [selectedClientIdForCredit, setSelectedClientIdForCredit] = useState<string>('');
  const [clientSearchQuery, setClientSearchQuery] = useState('');
  const [nonCreditClientMode, setNonCreditClientMode] = useState<'none' | 'existing' | 'new'>('none');

  const [creditName, setCreditName] = useState('');
  const [creditPhone, setCreditPhone] = useState('');
  const [creditId, setCreditId] = useState('');
  const [creditAddress, setCreditAddress] = useState('');
  const [creditEmail, setCreditEmail] = useState('');
  const [adminPin, setAdminPin] = useState('');
  const [adminPinError, setAdminPinError] = useState('');

  // Receipt image state
  const [receiptImage, setReceiptImage] = useState<string | null>(null);
  const [isUploadingReceipt, setIsUploadingReceipt] = useState(false);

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
          notes: 'Registrado automáticamente desde venta a crédito',
          createdAt: new Date().toISOString()
        });
        return newDocRef.id;
      }
    } catch (err) {
      console.error('Error recording client debt in CRM:', err);
      return null;
    }
  };

  const handlePayment = async () => {
    if (!selectedTable) return;
    const session = getSessionForTable(selectedTable.id);
    if (!session) return;
    if (isSubmittingPayment) return;

    if (!activeShift) {
      playErrorSound();
      alert('Operación Bloqueada: No hay un turno de caja abierto en este momento. Es obligatorio que el Cajero o Administrador realice la Apertura de Caja antes de facturar o procesar pagos.');
      return;
    }

    try {
      const isDelivery = selectedTable.id.startsWith('delivery-');
      const selectedCrmObj = (nonCreditClientMode === 'existing' && selectedClientIdForCredit)
        ? clients.find(c => c.id === selectedClientIdForCredit)
        : null;
      const availableAbonoCredit = Math.max(0, Number(selectedCrmObj?.creditBalance || 0));
      const appliedAbonoUSD = (useClientAbono && selectedCrmObj && availableAbonoCredit > 0 && paymentMethod !== 'credito' && paymentMethod !== 'mixto')
        ? Math.min(availableAbonoCredit, finalTotal, Math.max(0, Number(appliedAbonoInput) || 0))
        : 0;
      const baseRemainingUSD = Math.max(0, Number((finalTotal - appliedAbonoUSD).toFixed(2)));
      const isFullAbonoCoverage = appliedAbonoUSD > 0 && baseRemainingUSD <= 0.005;
      const normMethod = normalizeMethodCode(paymentMethod);
      const isIgtfForeignCash = !isFullAbonoCoverage && paymentMethod !== 'mixto' && settings?.igtfEnabled !== false && includeIgtf && isIgtfEligibleMethod(paymentMethod, paymentCurrency, selectedPaymentMethodObj);
      const igtfAmountUSD = isIgtfForeignCash ? Number((baseRemainingUSD * 0.03).toFixed(2)) : 0;
      const remainingToPayUSD = Number((baseRemainingUSD + igtfAmountUSD).toFixed(2));
      const totalWithIgtfUSD = Number((finalTotal + igtfAmountUSD).toFixed(2));

      // Validation for mandatory fields
      if (paymentMethod === 'mixto') {
        const totalMixed = mixedPayments.reduce((sum, p) => sum + p.amountUSD, 0);
        if (Math.abs(totalMixed - finalTotal) > 0.01) {
          alert(`El total de los pagos mixtos (${formatPrice(totalMixed)}) debe coincidir con el total a cobrar (${formatPrice(finalTotal)}).`);
          return;
        }
      }

      // Enforce reference & receipt image for all electronic payment methods (when remaining balance > 0)
      const isCashMethod = ['cash', 'efectivo_bs', 'pesos_cop'].includes(normMethod) || selectedPaymentMethodObj?.requiresReference === false;
      const isCopPayment = paymentCurrency === 'COP' || normMethod === 'pesos_cop' || selectedPaymentMethodObj?.currency === 'COP' || selectedPaymentMethodObj?.type === 'pesos_cop';
      const resolvedAmountCOP = isCopPayment ? Math.round(toCOP(remainingToPayUSD)) : undefined;

      if (!isFullAbonoCoverage && isCashMethod && paymentMethod !== 'mixto') {
        if (normMethod === 'cash' && cashReceivedUSD > 0 && cashReceivedUSD < remainingToPayUSD - 0.01) {
          alert(`El efectivo recibido (${formatPrice(cashReceivedUSD)}) es menor al total por cobrar (${formatPrice(remainingToPayUSD)}).`);
          return;
        }
        const recBsNum = Number(cashReceivedBs) || 0;
        const dueBsNum = remainingToPayUSD * exchangeRate;
        if (normMethod === 'efectivo_bs' && recBsNum > 0 && recBsNum < dueBsNum - 0.5) {
          alert(`El efectivo Bs. recibido (Bs. ${recBsNum.toFixed(2)}) es menor al total por cobrar (Bs. ${dueBsNum.toFixed(2)}).`);
          return;
        }
        if (isCopPayment && !selectedPaymentMethodObj?.requiresReference && cashReceivedCOP.trim() !== '') {
          const recCop = Math.round(Number(cashReceivedCOP) || 0);
          const dueCop = Math.round(toCOP(remainingToPayUSD));
          if (recCop > 0 && recCop < dueCop - 50) {
            alert(`El monto en pesos recibido (${formatCOP(recCop)}) es menor al total por cobrar (${formatCOP(dueCop)}).`);
            return;
          }
        }
      }

      if (!isFullAbonoCoverage && !isCashMethod && paymentMethod !== 'credito' && paymentMethod !== 'mixto') {
        if (!paymentRef.trim()) {
          alert('Por favor, ingresa el número de referencia del pago.');
          return;
        }
        if (!receiptImage) {
          alert('Es obligatorio subir la imagen o captura del comprobante de pago.');
          return;
        }
      }

      if (paymentMethod === 'mixto') {
        const hasDigitalInMixed = mixedPayments.some(p => p.method === 'pago_movil' || p.method === 'zelle' || p.method === 'punto' || p.method === 'transferencia');
        if (hasDigitalInMixed) {
          const missingRef = mixedPayments.some(p => (p.method === 'pago_movil' || p.method === 'zelle' || p.method === 'punto' || p.method === 'transferencia') && !p.reference?.trim());
          if (missingRef) {
            alert('Por favor, ingresa la referencia para cada método de pago electrónico en el pago mixto.');
            return;
          }
          if (!receiptImage) {
            alert('Es obligatorio subir la imagen o captura del comprobante de pago para la transacción.');
            return;
          }
        }
      }

      const accounts = session.accounts || [{ id: 'default', name: 'Cuenta 1', status: 'active' }];
      
      let isAdminPinValid = currentUser?.role === 'admin';
      if (paymentMethod === 'credito' && adminPin.trim()) {
        try {
          const q = query(collection(db, 'employees'), where('pin', '==', adminPin.trim()), where('role', '==', 'admin'));
          const snap = await getDocs(q);
          if (!snap.empty) {
            const adminEmp = snap.docs[0].data();
            if (adminEmp.status !== 'inactive') {
              isAdminPinValid = true;
            }
          }
        } catch (err) {
          console.error('Error validating admin PIN:', err);
        }
      }

      // Validation for mandatory fields
      if (paymentMethod === 'credito') {
        if (!creditName.trim() || !creditPhone.trim() || !creditId.trim()) {
          alert('Para otorgar crédito, es obligatorio seleccionar un cliente o registrar Nombre, Teléfono y Cédula / RIF.');
          return;
        }
        if (adminPin.trim() && !isAdminPinValid) {
          setAdminPinError('PIN de Administrador incorrecto.');
          return;
        }
      } else {
        if (nonCreditClientMode === 'new') {
          if (!creditName.trim() || !creditPhone.trim() || !creditId.trim()) {
            alert('Para registrar un nuevo cliente en el CRM, es obligatorio ingresar Nombre, Teléfono y Cédula / RIF.');
            return;
          }
        }
      }

      // Validate that if changeMethod === 'abono_cliente' with actual vuelto > 0, we have a CRM customer selected or being created
      const potentialExcessUSD = (() => {
        if (isFullAbonoCoverage || !isCashMethod) return 0;
        if (isCopPayment) return Math.max(0, ((Number(cashReceivedCOP) || 0) - Math.round(toCOP(remainingToPayUSD))) / (copRate > 0 ? copRate : 4000));
        if (normMethod === 'efectivo_bs') return Math.max(0, ((Number(cashReceivedBs) || 0) - (remainingToPayUSD * exchangeRate)) / (exchangeRate > 0 ? exchangeRate : 1));
        return Math.max(0, (cashReceivedUSD || 0) - remainingToPayUSD);
      })();

      if (potentialExcessUSD > 0.005 && changeMethod === 'abono_cliente') {
        const hasExistingClient = nonCreditClientMode === 'existing' && Boolean(selectedClientIdForCredit);
        const hasNewClient = nonCreditClientMode === 'new' && Boolean(creditName.trim() && creditPhone.trim() && creditId.trim());
        if (!hasExistingClient && !hasNewClient) {
          alert('Para acreditar el vuelto como Abono a Cuenta Cliente (CRM), selecciona un cliente registrado o registra uno nuevo en el bloque Control de Cliente (CRM).');
          return;
        }
      }

      setIsSubmittingPayment(true);

      // Resolve CRM client ID and data before processing
      let associatedClientId: string | null = session.clientId || null;
      let finalClientName = session.customerName || '';
      let finalClientPhone = session.customerPhone || '';
      let finalClientCedula = session.customerCedula || '';

      if (paymentMethod === 'credito') {
        associatedClientId = selectedClientIdForCredit || session.clientId || null;
        finalClientName = creditName.trim();
        finalClientPhone = creditPhone.trim();
        finalClientCedula = creditId.trim();
      } else {
        if (nonCreditClientMode === 'existing' && selectedClientIdForCredit) {
          associatedClientId = selectedClientIdForCredit;
          finalClientName = creditName.trim() || selectedCrmObj?.name || session.customerName || '';
          finalClientPhone = creditPhone.trim() || selectedCrmObj?.phone || session.customerPhone || '';
          finalClientCedula = creditId.trim() || selectedCrmObj?.cedula || session.customerCedula || '';
        } else if (nonCreditClientMode === 'new') {
          let foundClientId = '';
          const clientsRef = collection(db, 'clients');
          if (creditId.trim()) {
            const q = query(clientsRef, where('cedula', '==', creditId.trim()));
            const qSnap = await getDocs(q);
            if (!qSnap.empty) {
              foundClientId = qSnap.docs[0].id;
            }
          }

          if (foundClientId) {
            await updateDoc(doc(db, 'clients', foundClientId), {
              phone: creditPhone.trim(),
              address: creditAddress.trim(),
              correo: creditEmail.trim()
            });
            associatedClientId = foundClientId;
          } else {
            const newClientDoc = await addDoc(clientsRef, {
              name: creditName.trim(),
              phone: creditPhone.trim(),
              address: creditAddress.trim(),
              cedula: creditId.trim(),
              correo: creditEmail.trim(),
              debt: 0,
              creditBalance: 0,
              sentiment: 'happy',
              notes: 'Registrado automáticamente desde procesamiento de pago',
              createdAt: new Date().toISOString()
            });
            associatedClientId = newClientDoc.id;
          }
          finalClientName = creditName.trim();
          finalClientPhone = creditPhone.trim();
          finalClientCedula = creditId.trim();
        } else if (session.clientId) {
          const fallbackCrm = clients.find(c => c.id === session.clientId);
          associatedClientId = session.clientId;
          finalClientName = finalClientName || fallbackCrm?.name || '';
          finalClientPhone = finalClientPhone || fallbackCrm?.phone || '';
          finalClientCedula = finalClientCedula || fallbackCrm?.cedula || '';
        }
      }

      const recAccObj = activeFinanceAccounts.find(a => a.id === receivedFinanceAccountId) || null;
      const chgAccObj = activeFinanceAccounts.find(a => a.id === changeFinanceAccountId) || null;

      // Instant approval (Cash, Card, Full Abono, Admin-approved Credit, or digital payments when auto-close is enabled)
      const closeDineInOnReport = !isDelivery && settings?.closeDineInOnPaymentReport === true;
      const isCashType = !isFullAbonoCoverage && ['cash', 'efectivo_bs', 'pesos_cop'].includes(normMethod) && selectedPaymentMethodObj?.requiresReference !== true;
      const vueltoData = isCashType
        ? buildVueltoDetails({
            paymentMethod,
            methodCurrency: selectedPaymentMethodObj?.currency || paymentCurrency,
            totalUSD: remainingToPayUSD,
            cashReceivedUSD,
            cashReceivedBs: Number(cashReceivedBs) || 0,
            cashReceivedCOP: Number(cashReceivedCOP) || 0,
            changeCurrency,
            changeMethod,
            exchangeRate,
            copRate,
            receivedFinanceAccountId: recAccObj?.id,
            receivedFinanceAccountName: recAccObj?.name,
            changeFinanceAccountId: chgAccObj?.id,
            changeFinanceAccountName: chgAccObj?.name,
            changePaymentMethodId: changePaymentMethodId || undefined,
            changePaymentMethodName: changePaymentMethodName || undefined,
            abonoClientId: associatedClientId || undefined,
            abonoClientName: finalClientName || undefined,
            vueltoPagoMovilDetails: (changeMethod === 'pago_movil_vuelto' || changeMethod === 'transferencia_vuelto' || changeMethod === 'custom_vuelto')
              ? {
                  phone: vueltoPhone.trim(),
                  bank: vueltoBank,
                  idNumber: vueltoIdNumber.trim(),
                  reference: vueltoRef.trim()
                }
              : null
          })
        : null;

      let instantApproved = isFullAbonoCoverage ||
                              isCashType || 
                              selectedPaymentMethodObj?.requiresReference === false ||
                              paymentMethod === 'punto' || 
                              (paymentMethod === 'credito' && isAdminPinValid) ||
                              (closeDineInOnReport && (paymentMethod === 'pago_movil' || paymentMethod === 'zelle' || isCopPayment));
      
      if (paymentMethod === 'mixto') {
         instantApproved = mixedPayments.every(p => 
           ['efectivo', 'divisa', 'cash', 'efectivo_usd', 'efectivo_bs', 'pesos_cop', 'cop', 'efectivo_cop'].includes(p.method.toLowerCase()) || p.method === 'punto' || (closeDineInOnReport && (p.method === 'pago_movil' || p.method === 'zelle'))
         );
      }

      if (instantApproved) {
        const waiterName = currentUser?.name || localStorage.getItem('demo_user_name') || 'Mesero';
        const logMsg = isFullAbonoCoverage
          ? `Procesó pago 100% con Saldo a Favor CRM (${formatPrice(finalTotal)} ${activeCurrency})`
          : `Procesó pago instantáneo (${formatPrice(finalTotal)} ${activeCurrency})`;
        await logAction('finance', waiterName, logMsg, `${formatTableLabel(selectedTable.number)} - Método: ${isFullAbonoCoverage ? 'SALDO_FAVOR' : paymentMethod.toUpperCase()}`);

        const updatedAccounts = accounts.map((acc: any) => {
          if (acc.id === activeAccountId) {
            return { 
              ...acc, 
              status: 'paid',
              name: finalClientName || acc.name 
            };
          }
          return acc;
        });
        const allPaid = updatedAccounts.every((acc: any) => acc.status === 'paid');

        // Apply CRM Abono redemption atomically if applicable
        if (appliedAbonoUSD > 0.005 && associatedClientId) {
          const abonoTxRef = await addDoc(collection(db, 'transactions'), {
            sessionId: session.id,
            accountId: activeAccountId,
            shiftId: activeShift?.id || null,
            shiftName: activeShift?.shiftName || null,
            amount: Number(appliedAbonoUSD.toFixed(2)),
            amountCents: Math.round(appliedAbonoUSD * 100),
            method: 'saldo_favor',
            currency: 'USD',
            reference: 'SALDO-FAVOR-CRM',
            timestamp: new Date().toISOString(),
            approvedBy: waiterName,
            clientId: associatedClientId,
            clientName: finalClientName || null,
            abonoClientId: associatedClientId,
            abonoAmountUSD: Number(appliedAbonoUSD.toFixed(2))
          });

          await redeemClientAbono({
            clientId: associatedClientId,
            clientName: finalClientName,
            amountUSD: appliedAbonoUSD,
            txId: abonoTxRef.id,
            sessionId: session.id,
            registeredBy: waiterName,
            tableOrClientLabel: isDelivery
              ? (finalClientName || 'Delivery')
              : `${formatTableLabel(selectedTable.number)}${finalClientName ? ` (${finalClientName})` : ''}`
          });
        }

        // Record remaining transaction (or mixto)
        if (!isFullAbonoCoverage) {
          if (paymentMethod === 'mixto') {
            for (const mp of mixedPayments) {
              const mpAcc = findAccountsForMethod(activeFinanceAccounts, mp.method)[0];
              await addDoc(collection(db, 'transactions'), {
                sessionId: session.id,
                accountId: activeAccountId,
                shiftId: activeShift?.id || null,
                shiftName: activeShift?.shiftName || null,
                amount: mp.amountUSD,
                amountCents: Math.round(mp.amountUSD * 100),
                method: mp.method,
                reference: mp.reference,
                ...(mpAcc ? { receivedFinanceAccountId: mpAcc.id, receivedFinanceAccountName: mpAcc.name } : {}),
                timestamp: new Date().toISOString(),
                approvedBy: (closeDineInOnReport && (mp.method === 'pago_movil' || mp.method === 'zelle') ? 'Auto-Approved (Setting)' : 'Waiter'),
                clientId: associatedClientId || null,
                clientName: finalClientName || null
              });
            }
          } else if (remainingToPayUSD > 0.005) {
            const txDocRef = await addDoc(collection(db, 'transactions'), {
              sessionId: session.id,
              accountId: activeAccountId,
              shiftId: activeShift?.id || null,
              shiftName: activeShift?.shiftName || null,
              amount: remainingToPayUSD,
              amountCents: Math.round(remainingToPayUSD * 100),
              ...(igtfAmountUSD > 0 ? { igtfAmount: igtfAmountUSD, totalWithIgtfUSD: totalWithIgtfUSD } : {}),
              ...(normMethod === 'efectivo_bs' ? { amountBs: Number((remainingToPayUSD * exchangeRate).toFixed(2)) } : {}),
              method: paymentMethod,
              currency: isCopPayment ? 'COP' : paymentCurrency,
              ...(isCopPayment ? { amountCOP: resolvedAmountCOP, copRateUsed: copRate } : {}),
              ...(recAccObj ? { receivedFinanceAccountId: recAccObj.id, receivedFinanceAccountName: recAccObj.name } : {}),
              ...(vueltoData ? { ...vueltoData } : {}),
              reference: paymentRef || null,
              timestamp: new Date().toISOString(),
              approvedBy: paymentMethod === 'credito' ? (currentUser?.role === 'admin' ? 'Admin' : 'Admin PIN') : (closeDineInOnReport && (paymentMethod === 'pago_movil' || paymentMethod === 'zelle' || isCopPayment) ? 'Auto-Approved (Setting)' : 'Waiter'),
              clientId: associatedClientId || null,
              clientName: finalClientName || null
            });

            if (vueltoData) {
              await recordCrossCurrencyVuelto({
                txId: txDocRef.id,
                sessionId: session.id,
                paymentMethod,
                totalUSD: remainingToPayUSD,
                vuelto: vueltoData,
                shiftId: activeShift?.id || null,
                registeredBy: waiterName,
                tableOrClientLabel: isDelivery
                  ? (finalClientName || 'Delivery')
                  : `${formatTableLabel(selectedTable.number)}${finalClientName ? ` (${finalClientName})` : ''}`,
                activeCurrency
              });
            }
          }
        }

        if (paymentMethod === 'credito') {
          const resId = await processClientCreditDebt({
            clientId: selectedClientIdForCredit || undefined,
            nombre: creditName.trim(),
            tlf: creditPhone.trim(),
            cedula: creditId.trim(),
            direccion: creditAddress.trim() || 'Local / San Cristóbal',
            email: creditEmail.trim() || 'sin@correo.com'
          }, remainingToPayUSD);
          if (resId) {
            associatedClientId = resId;
          }
        }

        const effectiveSessionMethod = isFullAbonoCoverage ? 'saldo_favor' : paymentMethod;
        const effectiveSessionRef = isFullAbonoCoverage ? 'SALDO-FAVOR-CRM' : (paymentMethod === 'mixto' ? 'MIXTO' : (paymentRef || (paymentMethod === 'credito' ? 'CREDITO-CXC' : 'EFECTIVO')));

        if (allPaid) {
          await updateDoc(doc(db, 'sessions', session.id), { 
            status: 'completed',
            accounts: updatedAccounts,
            paymentStatus: 'validated',
            ...(associatedClientId ? { clientId: associatedClientId } : {}),
            customerName: finalClientName || session.customerName || accounts.find((a: any) => a.id === activeAccountId)?.name || 'Cliente',
            customerPhone: finalClientPhone || session.customerPhone || '',
            ...(finalClientCedula ? { customerCedula: finalClientCedula } : {}),
            totalAmount: totalWithIgtfUSD,
            payment: {
              method: effectiveSessionMethod,
              reference: effectiveSessionRef,
              currency: isFullAbonoCoverage ? 'USD' : (isCopPayment ? 'COP' : paymentCurrency),
              ...(isCopPayment && !isFullAbonoCoverage ? { amountCOP: resolvedAmountCOP, copRateUsed: copRate } : {}),
              ...(recAccObj && !isFullAbonoCoverage ? { receivedFinanceAccountId: recAccObj.id, receivedFinanceAccountName: recAccObj.name } : {}),
              ...(vueltoData ? { ...vueltoData } : {}),
              ...(appliedAbonoUSD > 0 ? { abonoAppliedUSD: Number(appliedAbonoUSD.toFixed(2)), abonoClientName: finalClientName } : {}),
              ...(igtfAmountUSD > 0 ? { igtfUSD: igtfAmountUSD } : {}),
              totalUSD: totalWithIgtfUSD,
              totalBs: totalWithIgtfUSD * exchangeRate,
              tipUSD: tipAmount,
              timestamp: new Date().toISOString(),
              receiptImage: receiptImage || null,
              mixedPayments: paymentMethod === 'mixto' ? mixedPayments : null,
              creditClient: (paymentMethod === 'credito' || finalClientName || associatedClientId) ? {
                clientId: associatedClientId || null,
                nombre: finalClientName || creditName.trim(),
                tlf: finalClientPhone || creditPhone.trim(),
                cedula: finalClientCedula || creditId.trim(),
                direccion: creditAddress.trim(),
                email: creditEmail.trim()
              } : null
            }
          });

          // Mark all kitchen orders in all accounts as delivered so ready banners clear immediately
          for (const acc of updatedAccounts) {
            try {
              const oSnap = await getDocs(collection(db, 'sessions', session.id, 'accounts', acc.id || 'default', 'orders'));
              await Promise.all(
                oSnap.docs
                  .filter(d => d.data().status !== 'delivered' && d.data().status !== 'cancelled')
                  .map(d => updateDoc(doc(db, 'sessions', session.id, 'accounts', acc.id || 'default', 'orders', d.id), { status: 'delivered' }))
              );
            } catch (orderErr) {
              console.warn('Error marking orders delivered on POS payment:', orderErr);
            }
          }

          // Close any ghost sessions
          const ghostSessions = activeSessions.filter(s => s.tableId === session.tableId && s.id !== session.id);
          for (const ghost of ghostSessions) {
            await updateDoc(doc(db, 'sessions', ghost.id), { status: 'completed' }).catch(console.error);
          }

          if (!isDelivery) {
            await updateDoc(doc(db, 'tables', selectedTable.id), { status: 'free' });
          }
          const completedSnapshot = {
            ...session,
            status: 'completed',
            accounts: updatedAccounts,
            paymentStatus: 'validated',
            ...(associatedClientId ? { clientId: associatedClientId } : {}),
            customerName: finalClientName || session.customerName || accounts.find((a: any) => a.id === activeAccountId)?.name || 'Cliente',
            customerPhone: finalClientPhone || session.customerPhone || '',
            ...(finalClientCedula ? { customerCedula: finalClientCedula } : {}),
            totalAmount: totalWithIgtfUSD,
            payment: {
              method: effectiveSessionMethod,
              reference: effectiveSessionRef,
              currency: isFullAbonoCoverage ? 'USD' : (isCopPayment ? 'COP' : paymentCurrency),
              ...(isCopPayment && !isFullAbonoCoverage ? { amountCOP: resolvedAmountCOP, copRateUsed: copRate } : {}),
              ...(recAccObj && !isFullAbonoCoverage ? { receivedFinanceAccountId: recAccObj.id, receivedFinanceAccountName: recAccObj.name } : {}),
              ...(vueltoData ? { ...vueltoData } : {}),
              ...(appliedAbonoUSD > 0 ? { abonoAppliedUSD: Number(appliedAbonoUSD.toFixed(2)), abonoClientName: finalClientName } : {}),
              ...(igtfAmountUSD > 0 ? { igtfUSD: igtfAmountUSD } : {}),
              totalUSD: totalWithIgtfUSD,
              totalBs: totalWithIgtfUSD * exchangeRate,
              tipUSD: tipAmount,
              timestamp: new Date().toISOString(),
              approvedBy: waiterName
            }
          };
          const paidOrdersSnapshot = [...activeOrders];
          setSelectedTable(null);
          setCart([]);
          setActiveTab('menu');
          openPosReceiptTicket(completedSnapshot, paidOrdersSnapshot);
        } else {
          await updateDoc(doc(db, 'sessions', session.id), {
            accounts: updatedAccounts,
            ...(associatedClientId ? { clientId: associatedClientId } : {})
          });
          const paidAccountSnapshot = {
            ...session,
            _accountId: activeAccountId,
            accounts: updatedAccounts,
            ...(associatedClientId ? { clientId: associatedClientId } : {}),
            customerName: finalClientName || accounts.find((a: any) => a.id === activeAccountId)?.name || session.customerName || 'Cliente',
            customerPhone: finalClientPhone || session.customerPhone || '',
            ...(finalClientCedula ? { customerCedula: finalClientCedula } : {}),
            totalAmount: totalWithIgtfUSD,
            payment: {
              accountId: activeAccountId,
              method: effectiveSessionMethod,
              reference: effectiveSessionRef,
              currency: isFullAbonoCoverage ? 'USD' : (isCopPayment ? 'COP' : paymentCurrency),
              ...(isCopPayment && !isFullAbonoCoverage ? { amountCOP: resolvedAmountCOP, copRateUsed: copRate } : {}),
              ...(recAccObj && !isFullAbonoCoverage ? { receivedFinanceAccountId: recAccObj.id, receivedFinanceAccountName: recAccObj.name } : {}),
              ...(vueltoData ? { ...vueltoData } : {}),
              ...(appliedAbonoUSD > 0 ? { abonoAppliedUSD: Number(appliedAbonoUSD.toFixed(2)), abonoClientName: finalClientName } : {}),
              ...(igtfAmountUSD > 0 ? { igtfUSD: igtfAmountUSD } : {}),
              totalUSD: totalWithIgtfUSD,
              totalBs: totalWithIgtfUSD * exchangeRate,
              tipUSD: tipAmount,
              timestamp: new Date().toISOString(),
              approvedBy: waiterName
            }
          };
          const paidOrdersSnapshot = [...activeOrders];
          const nextActive = updatedAccounts.find((acc: any) => acc.status !== 'paid');
          if (nextActive) setActiveAccountId(nextActive.id);
          setActiveTab('menu');
          openPosReceiptTicket(paidAccountSnapshot, paidOrdersSnapshot);
        }
      } else {
        // Non-instant payment -> if partial abono was enabled, apply it only at validation or instruct user
        if (appliedAbonoUSD > 0) {
          alert('Nota: La redención parcial de Saldo a Favor aplica al validar pagos instantáneos o desde Caja. Selecciona otro método instantáneo o procesa el cobro desde Caja.');
          setIsSubmittingPayment(false);
          return;
        }
        const waiterName = currentUser?.name || localStorage.getItem('demo_user_name') || 'Mesero';
        if (paymentMethod === 'credito') {
          await logAction('finance', waiterName, 'Solicitó crédito para cliente', `${formatTableLabel(selectedTable.number)} - Cliente: ${creditName.trim()} - Total: ${formatPrice(finalTotal)} ${activeCurrency}`);
        } else {
          await logAction('finance', waiterName, 'Registró pago pendiente de validación', `${formatTableLabel(selectedTable.number)} - Método: ${paymentMethod.toUpperCase()} - Total: ${formatPrice(finalTotal)} ${activeCurrency}`);
        }

        if (paymentMethod === 'credito') {
          await updateDoc(doc(db, 'sessions', session.id), {
            paymentStatus: 'pending_credit_approval',
            ...(associatedClientId ? { clientId: associatedClientId } : {}),
            customerName: finalClientName || session.customerName || accounts.find((a: any) => a.id === activeAccountId)?.name || 'Cliente',
            customerPhone: finalClientPhone || session.customerPhone || '',
            ...(finalClientCedula ? { customerCedula: finalClientCedula } : {}),
            totalAmount: finalTotal,
            pendingPayment: {
              accountId: activeAccountId,
              method: 'credito',
              totalUSD: finalTotal,
              totalBs: finalTotal * exchangeRate,
              tipUSD: tipAmount,
              timestamp: new Date().toISOString(),
              creditClient: {
                clientId: selectedClientIdForCredit || associatedClientId || null,
                nombre: creditName.trim(),
                tlf: creditPhone.trim(),
                cedula: creditId.trim(),
                direccion: creditAddress.trim(),
                email: creditEmail.trim()
              }
            }
          });
          
          if (!isDelivery) {
            await updateDoc(doc(db, 'tables', selectedTable.id), { status: 'waiting_bill' });
          }
          setSelectedTable(null);
          setCart([]);
          setActiveTab('menu');
          alert('ℹ️ Solicitud de crédito enviada. Debe ser autorizada por el Administrador o Caja.');
        } else {
          await updateDoc(doc(db, 'sessions', session.id), {
            paymentStatus: 'pending_validation',
            ...(associatedClientId ? { clientId: associatedClientId } : {}),
            customerName: finalClientName || session.customerName || accounts.find((a: any) => a.id === activeAccountId)?.name || 'Cliente',
            customerPhone: finalClientPhone || session.customerPhone || '',
            ...(finalClientCedula ? { customerCedula: finalClientCedula } : {}),
            totalAmount: finalTotal,
            pendingPayment: {
              accountId: activeAccountId,
              method: paymentMethod,
              reference: paymentMethod === 'mixto' ? 'MIXTO' : paymentRef.trim(),
              currency: isCopPayment ? 'COP' : paymentCurrency,
              ...(isCopPayment ? { amountCOP: resolvedAmountCOP, copRateUsed: copRate } : {}),
              ...(recAccObj ? { receivedFinanceAccountId: recAccObj.id, receivedFinanceAccountName: recAccObj.name } : {}),
              ...(vueltoData ? { ...vueltoData } : {}),
              totalUSD: finalTotal,
              totalBs: finalTotal * exchangeRate,
              tipUSD: tipAmount,
              receiptImage: receiptImage,
              timestamp: new Date().toISOString(),
              mixedPayments: paymentMethod === 'mixto' ? mixedPayments : null,
              client: (finalClientName || associatedClientId) ? {
                clientId: associatedClientId || null,
                nombre: finalClientName,
                tlf: finalClientPhone || creditPhone.trim(),
                cedula: finalClientCedula || creditId.trim(),
                direccion: creditAddress.trim(),
                email: creditEmail.trim()
              } : null
            }
          });

          if (!isDelivery) {
            await updateDoc(doc(db, 'tables', selectedTable.id), { status: 'waiting_bill' });
          }
          setSelectedTable(null);
          setCart([]);
          setActiveTab('menu');
          alert('ℹ️ Pago registrado. Esperando validación en Caja.');
        }
      }

      setIsPaying(false);
      setPaymentRef('');
      setReceiptImage(null);
      setSelectedClientIdForCredit('');
      setCreditName('');
      setCreditPhone('');
      setCreditId('');
      setCreditAddress('');
      setCreditEmail('');
      setAdminPin('');
      setAdminPinError('');
      setIncludeTip(true);
      setNonCreditClientMode('none');
      setCashReceivedUSD(0);
      setCashReceivedBs('');
      setCashReceivedCOP('');
      setChangeCurrency('USD');
      setChangeMethod('efectivo_usd');
      setVueltoPhone('');
      setVueltoBank(settings?.pagoMovilBanco || 'Banesco');
      setVueltoIdNumber('');
      setVueltoRef('');
      setReceivedFinanceAccountId('');
      setChangeFinanceAccountId('');
      setChangePaymentMethodId('');
      setChangePaymentMethodName('');
      setUseClientAbono(false);
      setAppliedAbonoInput('');
      setMixedPayments([]);
      setCurrentMixedAmount('');
    } catch (err) {
      console.error(err);
      alert('Error procesando el pago: ' + (err as Error).message);
    } finally {
      setIsSubmittingPayment(false);
    }
  };

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploadingReceipt(true);
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const MAX_WIDTH = 500;
        const MAX_HEIGHT = 500;
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > MAX_WIDTH) {
            height *= MAX_WIDTH / width;
            width = MAX_WIDTH;
          }
        } else {
          if (height > MAX_HEIGHT) {
            width *= MAX_HEIGHT / height;
            height = MAX_HEIGHT;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, width, height);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.7);
          setReceiptImage(dataUrl);
          setIsUploadingReceipt(false);
        }
      };
      img.src = event.target?.result as string;
    };
    reader.readAsDataURL(file);
  };

  const handleAddAccount = async () => {
    if (!selectedTable) return;
    const session = getSessionForTable(selectedTable.id);
    if (!session) return;
    if (!newAccountName.trim()) return;
    
    try {
      const accounts = session.accounts || [{ id: 'default', name: 'Cuenta 1', status: 'active' }];
      const newAccountId = 'cuenta-' + Date.now();
      
      const newAccounts = [...accounts, { id: newAccountId, name: newAccountName.trim(), status: 'active' }];
      
      await updateDoc(doc(db, 'sessions', session.id), { accounts: newAccounts });
      
      // Add audit log
      const waiterName = currentUser?.name || localStorage.getItem('demo_user_name') || 'Mesero';
      await logAction('order', waiterName, 'Abrió una cuenta', `${formatTableLabel(selectedTable.number)} - Cuenta: ${newAccountName.trim()}`);

      setActiveAccountId(newAccountId);
      setIsAddingAccount(false);
      setNewAccountName('');
    } catch (err) {
      console.error(err);
    }
  };

  const activeOrdersTotal = activeOrders.reduce((acc, o) => {
    const itemPrice = o.price !== undefined ? o.price : (menu.find(m => m.name === o.itemName)?.price || 0);
    return acc + (itemPrice * (o.quantity || 1));
  }, 0);

  const waiterCouponDiscount = useMemo(() => {
    if (!appliedWaiterCoupon) return 0;
    if (appliedWaiterCoupon.minSpend && activeOrdersTotal < appliedWaiterCoupon.minSpend) return 0;
    let disc = 0;
    if (appliedWaiterCoupon.discountType === 'percentage') {
      disc = (activeOrdersTotal * appliedWaiterCoupon.discountValue) / 100;
      if (appliedWaiterCoupon.maxDiscount && disc > appliedWaiterCoupon.maxDiscount) {
        disc = appliedWaiterCoupon.maxDiscount;
      }
    } else {
      disc = appliedWaiterCoupon.discountValue;
    }
    return Math.min(disc, activeOrdersTotal);
  }, [appliedWaiterCoupon, activeOrdersTotal]);

  const activeOrdersSubtotalAfterCoupon = Math.max(0, activeOrdersTotal - waiterCouponDiscount);
  const selectedSession = selectedTable ? getSessionForTable(selectedTable.id) : null;
  const isDeliveryOrTakeoutSession = Boolean(
    selectedTable?.id === 'delivery' || 
    selectedTable?.id?.startsWith('delivery') || 
    selectedSession?.type === 'delivery' || 
    selectedSession?.type === 'pickup' || 
    selectedSession?.type === 'takeout' || 
    Boolean(selectedSession?.deliveryType)
  );
  const showServiceCharge = !isDeliveryOrTakeoutSession && settings?.serviceChargeEnabled !== false && settings?.suggestedTipsEnabled !== false;
  const tipAmount = includeTip && showServiceCharge ? activeOrdersSubtotalAfterCoupon * (servicePercent / 100) : 0;
  const deliveryFeeAmount = (isDeliveryOrTakeoutSession && selectedSession?.deliveryType !== 'pickup') ? Number(selectedSession?.deliveryFee || 0) : 0;
  const finalTotal = activeOrdersSubtotalAfterCoupon + tipAmount + deliveryFeeAmount;

  const openWaiterPaymentModal = (session: any) => {
    const linkedClientId =
      session?.clientId ||
      session?.accounts?.find((a: any) => a.id === activeAccountId)?.clientId ||
      '';
    if (linkedClientId) {
      const matched = clients.find(c => c.id === linkedClientId);
      setNonCreditClientMode('existing');
      setSelectedClientIdForCredit(linkedClientId);
      setCreditName(matched?.name || session?.customerName || '');
      setCreditPhone(matched?.phone || session?.customerPhone || '');
      setCreditId(matched?.cedula || session?.customerCedula || '');
      setCreditAddress(matched?.address || session?.customerAddress || '');
      setCreditEmail(matched?.correo || '');
    } else {
      setNonCreditClientMode('none');
      setSelectedClientIdForCredit('');
      setCreditName('');
      setCreditPhone('');
      setCreditId('');
      setCreditAddress('');
      setCreditEmail('');
    }
    setUseClientAbono(false);
    setAppliedAbonoInput('');
    setIsPaying(true);
  };

  return (
    <div className="relative h-full flex flex-col gap-4">
      {/* KITCHEN ALERTS BANNER - Always visible at top of Waiter View */}
      {activeReadyOrders.length > 0 && (
        <div className="bg-emerald-50 border border-emerald-200/80 rounded-2xl p-3.5 sm:p-4 shrink-0 shadow-sm">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="animate-bounce text-base">🔔</span>
              <span className="text-xs sm:text-sm font-black uppercase text-emerald-900 tracking-wider">
                ¡HAY {activeReadyOrders.length} {activeReadyOrders.length === 1 ? 'PLATILLO LISTO' : 'PLATILLOS LISTOS'} PARA SERVIR!
              </span>
            </div>
            <button 
              onClick={() => setShowReadyDetails(!showReadyDetails)}
              className="text-[10px] sm:text-xs font-black text-emerald-700 bg-emerald-100 hover:bg-emerald-200 px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
            >
              {showReadyDetails ? 'Ocultar' : 'Ver Detalles'}
            </button>
          </div>
          
          {showReadyDetails && (
            <div className="space-y-2 mt-3 max-h-44 overflow-auto pr-1">
              {activeReadyOrders.map(order => {
                const match = order.docRefPath?.match(/sessions\/([^\/]+)/);
                const sessionId = match ? match[1] : null;
                const session = activeSessions.find(s => s.id === sessionId);
                let targetLabel = 'Desconocido';
                if (session) {
                  if (session.type === 'delivery') {
                    targetLabel = `Llevar: ${session.customerName || 'Cliente'}`;
                  } else {
                    const table = tables.find(t => t.id === session.tableId);
                    targetLabel = table ? formatTableLabel(table.number) : formatTableLabel(session.tableNumber || session.tableId);
                  }
                }
                return (
                  <div key={order.id} className="flex items-center justify-between bg-white p-2.5 sm:p-3 rounded-xl border border-emerald-100/60 shadow-sm text-xs gap-3">
                    <div className="flex flex-col">
                      <span className="font-extrabold text-slate-800 text-sm">
                        {order.quantity}x {order.itemName}
                      </span>
                      <span className="text-[11px] text-slate-500 font-bold mt-0.5">
                        Para: <span className="text-emerald-700 font-extrabold">{targetLabel}</span>
                      </span>
                    </div>
                    <button
                      onClick={async (e) => {
                        e.stopPropagation();
                        try {
                          await updateDoc(doc(db, order.docRefPath), { status: 'delivered' });
                        } catch (err) {
                          console.error("Error marking delivered:", err);
                        }
                      }}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-3 py-1.5 rounded-xl text-xs shadow-sm transition-transform active:scale-95 flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      <Check size={13} /> Entregado
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div className="flex-1 flex gap-8 min-h-0">
        {/* Left: Table Map & Delivery */}
        <div className={`flex-1 overflow-hidden flex flex-col transition-all duration-300 ${selectedTable ? 'hidden lg:flex lg:mr-[540px] xl:mr-[600px]' : 'flex'}`}>
          {/* TOP METRICS & STATS SUMMARY BAR - ULTRA COMPACT TO MAXIMIZE TABLE VISIBILITY */}
          <div className="grid grid-cols-4 gap-1.5 sm:gap-3 mb-2 sm:mb-3.5 shrink-0">
            {/* Stat 1: Libres */}
            <div className="bg-white/90 backdrop-blur-xs p-1.5 sm:p-2.5 rounded-xl border border-slate-200/80 shadow-2xs flex items-center justify-between min-w-0">
              <div className="min-w-0">
                <span className="text-[8px] sm:text-[10px] font-extrabold uppercase text-slate-400 tracking-tight block truncate">Libres</span>
                <span className="text-xs sm:text-base font-black text-slate-800 leading-tight">
                  {tables.filter(t => t.status === 'free').length}<span className="text-[9px] sm:text-xs font-semibold text-slate-400">/{tables.length}</span>
                </span>
              </div>
              <div className="w-6 h-6 sm:w-8 sm:h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold shrink-0 ml-1">
                <Users size={12} className="sm:hidden" />
                <Users size={16} className="hidden sm:block" />
              </div>
            </div>

            {/* Stat 2: Ocupadas */}
            <div className="bg-white/90 backdrop-blur-xs p-1.5 sm:p-2.5 rounded-xl border border-slate-200/80 shadow-2xs flex items-center justify-between min-w-0">
              <div className="min-w-0">
                <span className="text-[8px] sm:text-[10px] font-extrabold uppercase text-slate-400 tracking-tight block truncate">Ocupadas</span>
                <span className="text-xs sm:text-base font-black text-rose-600 leading-tight">
                  {tables.filter(t => t.status !== 'free').length}
                </span>
              </div>
              <div className="w-6 h-6 sm:w-8 sm:h-8 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center font-bold shrink-0 ml-1">
                <Clock size={12} className="sm:hidden" />
                <Clock size={16} className="hidden sm:block" />
              </div>
            </div>

            {/* Stat 3: Platos Listos */}
            <div className="bg-white/90 backdrop-blur-xs p-1.5 sm:p-2.5 rounded-xl border border-slate-200/80 shadow-2xs flex items-center justify-between min-w-0">
              <div className="min-w-0">
                <span className="text-[8px] sm:text-[10px] font-extrabold uppercase text-slate-400 tracking-tight block truncate">Listos</span>
                <span className="text-xs sm:text-base font-black text-emerald-600 leading-tight flex items-center gap-0.5">
                  {activeReadyOrders.length}
                  {activeReadyOrders.length > 0 && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping inline-block" />}
                </span>
              </div>
              <div className="w-6 h-6 sm:w-8 sm:h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold shrink-0 ml-1">
                <Zap size={12} className="sm:hidden" />
                <Zap size={16} className="hidden sm:block" />
              </div>
            </div>

            {/* Stat 4: Delivery / Llevar */}
            <div className="bg-gradient-to-br from-slate-900 to-slate-800 text-white p-1.5 sm:p-2.5 rounded-xl shadow-2xs flex items-center justify-between min-w-0">
              <div className="min-w-0">
                <span className="text-[8px] sm:text-[10px] font-extrabold uppercase text-slate-300 tracking-tight block truncate">Delivery</span>
                <span className="text-xs sm:text-base font-black text-amber-400 leading-tight">
                  {activeSessions.filter(s => s.type === 'delivery').length}
                </span>
              </div>
              <button
                onClick={() => setIsCreatingDelivery(true)}
                className="w-6 h-6 sm:w-8 sm:h-8 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 flex items-center justify-center font-extrabold transition-all active:scale-95 cursor-pointer shrink-0 ml-1 shadow-xs"
                title="Nuevo Pedido Delivery"
              >
                <Plus size={12} className="sm:hidden" />
                <Plus size={16} className="hidden sm:block" />
              </button>
            </div>
          </div>

          {/* HEADER & TABLE STATUS FILTER */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3 mb-2.5 sm:mb-4 shrink-0">
            <div className="flex items-center gap-2">
              <div className="p-2 bg-black text-white rounded-xl shadow-sm">
                <Sparkles size={16} />
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-black uppercase tracking-wider text-slate-900">Mapa del Salón</h2>
                <p className="text-slate-500 text-[11px]">
                  Atendiendo como: <strong className="text-indigo-600 font-extrabold">{currentUser?.name || localStorage.getItem('demo_user_name') || 'Mesero'}</strong>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  playClickSound();
                  setShowDailyAccountsView(prev => !prev);
                }}
                style={showDailyAccountsView ? { backgroundColor: brandColor, color: '#ffffff' } : undefined}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold flex items-center gap-1.5 transition-all cursor-pointer border ${
                  showDailyAccountsView
                    ? 'text-white border-transparent shadow-md'
                    : 'bg-white text-slate-800 border-slate-200 hover:border-slate-300 shadow-2xs'
                }`}
              >
                <Receipt size={13} />
                <span>Cuentas del Día</span>
                <span className={`px-1.5 py-0.2 rounded-md text-[10px] font-black ${
                  showDailyAccountsView ? 'bg-white/20 text-white' : 'bg-brand-soft text-brand'
                }`}>
                  {todayPosAccounts.length}
                </span>
              </button>

              {!showDailyAccountsView && (
              <div className="flex flex-wrap gap-1 bg-slate-200/70 p-1 rounded-xl self-start sm:self-auto">
                {[
                  { id: 'all', label: `Todas (${tables.length})` },
                  { id: 'free', label: `Libres (${tables.filter(t => t.status === 'free').length})`, dot: 'bg-emerald-500' },
                  { id: 'occupied', label: `Ocupadas (${tables.filter(t => t.status !== 'free').length})`, dot: 'bg-rose-500' },
                  { id: 'ready', label: `Con Platos (${activeReadyOrders.length})`, dot: 'bg-emerald-500 animate-pulse' },
                ].map(f => (
                  <button
                    key={f.id}
                    onClick={() => setTableFilter(f.id as any)}
                    style={tableFilter === f.id ? { backgroundColor: brandColor, color: '#ffffff' } : undefined}
                    className={`px-3 py-1 rounded-lg text-[11px] font-extrabold flex items-center gap-1.5 transition-all cursor-pointer ${
                      tableFilter === f.id ? 'text-white shadow-md' : 'text-slate-600 hover:text-black hover:bg-white/80'
                    }`}
                  >
                    {f.dot && <span className={`w-1.5 h-1.5 rounded-full ${f.dot}`} />}
                    {f.label}
                  </button>
                ))}
              </div>
              )}
            </div>
          </div>

          {/* FULL-SCREEN INLINE VIEW: CUENTAS DEL DÍA & TICKETS (POS) */}
          {showDailyAccountsView ? (() => {
            const sourceList = dailyScope === 'all'
              ? allPosReconciledAccounts
              : dailyScope === 'shift'
                ? shiftPosAccounts
                : todayPosAccounts;

            const filteredAccounts = sourceList.filter((session) => {
              const isDel = isPosDeliverySession(session);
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
                  matchedTable ? `mesa ${matchedTable.number}` : '',
                  session.tableNumber ? `mesa ${session.tableNumber}` : '',
                  session.tableName || '',
                  session.id
                ].filter(Boolean).join(' ').toLowerCase();
                return haystack.includes(q);
              }
              return true;
            });

            // Total Facturado includes ALL invoiced accounts (cash, digital, credit, etc.)
            const filteredInvoicedTotal = filteredAccounts.reduce((sum, s) => {
              return sum + Number(s.payment?.totalUSD ?? s.totalAmount ?? 0);
            }, 0);
            const filteredCreditTotal = filteredAccounts.reduce((sum, s) => {
              const m = (s.payment?.method || s.paymentMethod || '').toLowerCase();
              if (m !== 'credito') return sum;
              return sum + Number(s.payment?.totalUSD ?? s.totalAmount ?? 0);
            }, 0);

            return (
              <div className="flex-1 overflow-auto pr-1 pb-24 md:pb-8 space-y-4">
                <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setShowDailyAccountsView(false)}
                      className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      <ArrowLeft size={14} />
                      <span>Volver al Salón</span>
                    </button>
                    <div>
                      <h3 className="font-black text-sm sm:text-base text-slate-900">
                        Cuentas Facturadas &amp; Tickets ({filteredAccounts.length})
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Lo facturado {dailyScope === 'today' ? 'hoy' : dailyScope === 'shift' ? 'en el turno activo' : 'en el historial'}. Toca cualquier fila para abrir su ticket.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 bg-slate-50 px-3.5 py-2 rounded-xl border border-slate-200/70 self-start md:self-auto">
                    <div>
                      <span className="text-[9px] uppercase font-extrabold text-slate-400 block">Total Facturado</span>
                      <span className="text-base font-black text-slate-900">{formatPrice(filteredInvoicedTotal)}</span>
                      {filteredCreditTotal > 0 && (
                        <span className="text-[9px] font-bold text-purple-600 block">
                          Incl. {formatPrice(filteredCreditTotal)} crédito
                        </span>
                      )}
                    </div>
                    <div className="h-6 w-px bg-slate-200" />
                    <div>
                      <span className="text-[9px] uppercase font-extrabold text-slate-400 block">Bs.</span>
                      <span className="text-xs font-bold font-mono text-slate-600">Bs. {(filteredInvoicedTotal * exchangeRate).toFixed(2)}</span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col lg:flex-row gap-2.5 items-stretch lg:items-center justify-between">
                  <div className="relative flex-1 max-w-md">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={dailySearch}
                      onChange={(e) => setDailySearch(e.target.value)}
                      placeholder="Buscar mesa, cliente, mesero, método o ref..."
                      className="w-full pl-9 pr-8 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                    />
                    {dailySearch && (
                      <button
                        type="button"
                        onClick={() => setDailySearch('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex bg-slate-200/70 p-1 rounded-xl">
                      {[
                        { id: 'all', label: 'Todas' },
                        { id: 'dinein', label: 'Mesas' },
                        { id: 'delivery', label: 'Delivery' }
                      ].map(f => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setDailyTypeFilter(f.id as any)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                            dailyTypeFilter === f.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                    <div className="flex bg-slate-200/70 p-1 rounded-xl">
                      {[
                        { id: 'today', label: 'Hoy' },
                        { id: 'shift', label: 'Turno Activo' },
                        { id: 'all', label: 'Historial' }
                      ].map(sc => (
                        <button
                          key={sc.id}
                          type="button"
                          onClick={() => setDailyScope(sc.id as any)}
                          style={dailyScope === sc.id ? { backgroundColor: brandColor, color: '#ffffff' } : undefined}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                            dailyScope === sc.id ? 'text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {sc.label}
                        </button>
                      ))}
                    </div>
                    <div className="flex bg-slate-200/70 p-1 rounded-xl" title="Cambiar vista">
                      <button
                        type="button"
                        onClick={() => setDailyViewMode('list')}
                        className={`px-2 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer ${
                          dailyViewMode === 'list' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                        }`}
                        title="Vista de Lista"
                      >
                        <List size={13} />
                        <span className="hidden sm:inline">Lista</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDailyViewMode('cards')}
                        className={`px-2 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer ${
                          dailyViewMode === 'cards' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                        }`}
                        title="Vista de Tarjetas"
                      >
                        <LayoutGrid size={13} />
                        <span className="hidden sm:inline">Tarjetas</span>
                      </button>
                    </div>
                  </div>
                </div>

                {filteredAccounts.length === 0 ? (
                  <div className="bg-white rounded-3xl p-10 text-center border border-slate-200/80">
                    <Receipt size={38} className="mx-auto text-slate-300 mb-2" />
                    <p className="font-bold text-sm text-slate-700">No hay cuentas facturadas en este filtro</p>
                    <p className="text-xs text-slate-400 mt-1">Cada mesa o delivery facturado aparecerá aquí con su ticket listo.</p>
                  </div>
                ) : dailyViewMode === 'list' ? (
                  <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-50/90 border-b border-slate-200/80 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                            <th className="py-2.5 px-3.5">Hora</th>
                            <th className="py-2.5 px-3.5">Origen</th>
                            <th className="py-2.5 px-3.5">Cliente</th>
                            <th className="py-2.5 px-3.5 hidden md:table-cell">Mesero</th>
                            <th className="py-2.5 px-3.5">Método</th>
                            <th className="py-2.5 px-3.5 text-right">Facturado</th>
                            <th className="py-2.5 px-3.5 text-right">Ticket</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-xs">
                          {filteredAccounts.map((session) => {
                            const isCredit = (session.payment?.method || session.paymentMethod) === 'credito';
                            const paidAccount = session.accounts?.find((a: any) => a.id === (session._accountId || session.payment?.accountId) || a.status === 'paid');
                            const displayName = isCredit
                              ? session.payment?.creditClient?.nombre || session.customerName || 'Cliente Crédito'
                              : session.customerName || paidAccount?.name || session.accounts?.[0]?.name || 'Cliente';
                            const isDel = isPosDeliverySession(session);
                            const matchedTable = tables.find((t: any) => t.id === session.tableId);
                            const tableLabel = isDel
                              ? (session.deliveryType === 'pickup' || session.type === 'pickup' ? 'Para Llevar' : 'Delivery')
                              : matchedTable
                                ? formatTableLabel(matchedTable.number)
                                : session.tableName
                                  ? formatTableLabel(session.tableName)
                                  : session.tableNumber
                                    ? formatTableLabel(session.tableNumber)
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
                                  openPosReceiptTicket(session);
                                }}
                                className="hover:bg-slate-50/90 transition-colors cursor-pointer group"
                              >
                                <td className="py-2.5 px-3.5 whitespace-nowrap font-mono text-[11px] text-slate-600">
                                  <span className="font-bold text-slate-800">{timeStr}</span>
                                  {dailyScope !== 'today' && dateStr && (
                                    <span className="text-slate-400 ml-1.5">{dateStr}</span>
                                  )}
                                </td>
                                <td className="py-2.5 px-3.5 whitespace-nowrap">
                                  <span className="inline-flex items-center gap-1 font-bold text-[10px] uppercase bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md">
                                    {isDel ? (session.deliveryType === 'pickup' || session.type === 'pickup' ? '🛍️' : '🚚') : '🪑'} {tableLabel}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3.5 font-bold text-slate-900 max-w-[160px] truncate group-hover:text-brand transition-colors">
                                  {displayName}
                                </td>
                                <td className="py-2.5 px-3.5 text-slate-500 hidden md:table-cell whitespace-nowrap">
                                  {session.waiterName || 'POS'}
                                </td>
                                <td className="py-2.5 px-3.5 whitespace-nowrap">
                                  <span className={`px-2 py-0.5 rounded-md font-black text-[9px] uppercase tracking-wider ${
                                    isCredit ? 'bg-purple-50 text-purple-600' : 'bg-emerald-50 text-emerald-700'
                                  }`}>
                                    {payMethod}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                                  <span className="font-black text-slate-900 text-sm block">{formatPrice(totalUSD)}</span>
                                  <span className="text-[9px] font-mono text-slate-400">Bs. {totalBs.toFixed(2)}</span>
                                </td>
                                <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg btn-brand text-[10px] font-bold">
                                    <Printer size={11} />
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
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
                    {filteredAccounts.map((session) => {
                      const isCredit = (session.payment?.method || session.paymentMethod) === 'credito';
                      const paidAccount = session.accounts?.find((a: any) => a.id === (session._accountId || session.payment?.accountId) || a.status === 'paid');
                      const displayName = isCredit
                        ? session.payment?.creditClient?.nombre || session.customerName || 'Cliente Crédito'
                        : session.customerName || paidAccount?.name || session.accounts?.[0]?.name || 'Cliente';
                      const isDel = isPosDeliverySession(session);
                      const matchedTable = tables.find((t: any) => t.id === session.tableId);
                      const tableLabel = isDel
                        ? (session.deliveryType === 'pickup' || session.type === 'pickup' ? '🛍️ Para Llevar' : '🚚 Delivery')
                        : matchedTable
                          ? `🪑 ${formatTableLabel(matchedTable.number)}`
                          : session.tableName
                            ? `🪑 ${formatTableLabel(session.tableName)}`
                            : session.tableNumber
                              ? `🪑 ${formatTableLabel(session.tableNumber)}`
                              : '🪑 Mesa';
                      const totalUSD = Number(session.payment?.totalUSD ?? session.totalAmount ?? 0);
                      const totalBs = totalUSD * exchangeRate;
                      const payMethod = session.payment?.method || session.paymentMethod || 'Pago';
                      const ts = session.payment?.timestamp || session.completedAt || session.createdAt || session.startTime;
                      const dateObj = ts ? new Date(ts) : null;
                      const timeStr = dateObj && !Number.isNaN(dateObj.getTime())
                        ? dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                        : 'N/A';

                      return (
                        <button
                          key={session._entryKey || session.id}
                          type="button"
                          onClick={() => {
                            playClickSound();
                            openPosReceiptTicket(session);
                          }}
                          className="bg-white p-3.5 rounded-2xl border border-slate-200/80 shadow-xs hover:shadow-md hover:border-slate-300 transition-all text-left flex flex-col justify-between gap-2.5 cursor-pointer group"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 space-y-0.5">
                              <span className="inline-block font-extrabold text-[10px] uppercase bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md">
                                {tableLabel}
                              </span>
                              <p className="font-bold text-sm text-slate-900 truncate group-hover:text-brand transition-colors">
                                {displayName}
                              </p>
                              <p className="text-[10px] text-slate-500 truncate">
                                {session.waiterName || 'POS'} • {timeStr}
                              </p>
                            </div>
                            <div className="text-right shrink-0">
                              <span className="text-sm font-black text-slate-900 block">{formatPrice(totalUSD)}</span>
                              <span className="text-[9px] font-mono text-slate-400 block">Bs. {totalBs.toFixed(2)}</span>
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2">
                            <span className={`px-1.5 py-0.5 rounded font-black text-[9px] uppercase tracking-wider ${
                              isCredit ? 'bg-purple-50 text-purple-600' : 'bg-emerald-50 text-emerald-700'
                            }`}>
                              {payMethod}
                            </span>
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg btn-brand text-[10px] font-bold">
                              <Printer size={11} />
                              <span>Ver Ticket</span>
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })() : (
          /* TABLES & DELIVERY CONTAINER */
          <div className="flex-1 relative rounded-3xl overflow-auto pr-1">
            {tables.length === 0 && activeSessions.filter(s => s.type === 'delivery').length === 0 && (
              <div className="absolute inset-0 flex items-center justify-center text-gray-400 font-medium italic">
                Sin mesas cargadas. Ve a Admin para configurar el restaurante.
              </div>
            )}
            
            {/* GRID DE MESAS */}
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3.5 sm:gap-4 mb-8">
              {filteredTables.map((table) => {
                const session = getSessionForTable(table.id);
                const hasReadyOrders = session && activeReadyOrders.some(o => o.docRefPath?.includes(`/sessions/${session.id}/`));
                const isStarred = isBookmarked(table.id, 'table');
                
                // Calculate session duration if active
                const durationMinutes = session?.createdAt 
                  ? Math.max(1, Math.floor((Date.now() - new Date(session.createdAt).getTime()) / 60000))
                  : null;

                const isWaitingBill = table.status === 'waiting_bill';

                return (
                  <motion.button
                    key={table.id}
                    whileHover={{ y: -3, scale: 1.02 }}
                    whileTap={{ scale: 0.97 }}
                    onClick={() => {
                      setFirstAccountName('');
                      setSelectedTable(table);
                    }}
                    className={`min-h-[135px] p-3.5 rounded-2xl flex flex-col justify-between transition-all relative group/card cursor-pointer border text-left ${
                      table.status === 'free' 
                        ? 'bg-white border-slate-200/90 shadow-sm hover:border-slate-800 hover:shadow-md' 
                        : hasReadyOrders
                          ? 'bg-emerald-500 text-white border-emerald-400 shadow-lg shadow-emerald-500/20 animate-pulse'
                          : isWaitingBill
                            ? 'bg-amber-500 text-slate-950 border-amber-400 shadow-md'
                            : 'bg-slate-900 text-white border-slate-800 shadow-md hover:border-rose-500'
                    }`}
                  >
                    {/* Top Row: Bookmark & Status Badge */}
                    <div className="flex items-start justify-between gap-1 w-full">
                      <div className="flex items-center gap-1">
                        <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-md tracking-wider ${
                          table.status === 'free'
                            ? 'bg-emerald-100 text-emerald-800'
                            : hasReadyOrders
                              ? 'bg-white text-emerald-900 font-extrabold'
                              : isWaitingBill
                                ? 'bg-slate-950 text-amber-400 font-extrabold'
                                : 'bg-rose-500/90 text-white font-extrabold'
                        }`}>
                          {table.status === 'free' ? 'LIBRE' : hasReadyOrders ? '🔔 LISTO' : isWaitingBill ? '💳 POR COBRAR' : 'OCUPADA'}
                        </span>
                      </div>

                      {currentUser?.role === 'admin' && (
                        <div
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleBookmark({
                              id: table.id,
                              type: 'table',
                              name: formatTableLabel(table.number, { padZero: true }),
                              details: table.status === 'free' ? 'Disponible' : 'Ocupada'
                            });
                          }}
                          className={`p-1 rounded-lg transition-all z-10 cursor-pointer ${
                            isStarred 
                              ? 'bg-amber-400/30 text-amber-300' 
                              : 'text-slate-400 opacity-0 group-hover/card:opacity-100 hover:bg-white/20'
                          }`}
                          title={isStarred ? "Quitar de Marcadores" : "Añadir a Marcadores"}
                        >
                          <Star size={13} className={isStarred ? "fill-amber-400 text-amber-400" : ""} />
                        </div>
                      )}
                    </div>

                    {/* Middle: Table Number & Capacity */}
                    <div className="my-2">
                      <div className="flex items-baseline gap-1">
                        <span className="text-[11px] font-extrabold opacity-70 uppercase tracking-widest">MESA</span>
                        <span className="text-2xl font-black tracking-tight uppercase">
                          {stripMesaPrefix(table.number).padStart(2, '0')}
                        </span>
                      </div>

                      {table.capacity && (
                        <div className="flex items-center gap-1 text-[10px] font-bold opacity-75 mt-0.5">
                          <Users size={11} /> {table.capacity} pax
                        </div>
                      )}
                    </div>

                    {/* Bottom: Session Info or Free prompt */}
                    <div className="pt-2 border-t border-current/10 flex items-center justify-between text-[10px] font-extrabold">
                      {session ? (
                        <>
                          <span className="truncate max-w-[90px] opacity-90">
                            {session.customerName || session.waiterName || 'Comanda activa'}
                          </span>
                          {durationMinutes !== null && (
                            <span className="flex items-center gap-0.5 opacity-80 shrink-0">
                              <Clock size={10} /> {durationMinutes}m
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="text-slate-400 group-hover/card:text-slate-900 transition-colors">
                          + Abrir Comanda
                        </span>
                      )}
                    </div>
                  </motion.button>
                );
              })}
            </div>

            {/* SECCIÓN DELIVERY / PARA LLEVAR REDISEÑADA */}
            <div className="mt-8 border-t border-slate-200/80 pt-6">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 bg-amber-500 text-slate-950 rounded-xl shadow-sm">
                    <ShoppingBag size={18} />
                  </div>
                  <div>
                    <h2 className="text-base font-black uppercase text-slate-900 tracking-wider">Delivery / Para Llevar</h2>
                    <p className="text-slate-500 text-[11px]">Pedidos express y despachos en curso.</p>
                  </div>
                </div>

                <button
                  onClick={() => setIsCreatingDelivery(true)}
                  style={{ backgroundColor: brandColor, color: '#ffffff' }}
                  className="text-white px-4 py-2 rounded-xl text-xs font-black flex items-center gap-2 transition-all shadow-sm hover:scale-105 active:scale-95 cursor-pointer"
                >
                  <Plus size={14} /> Nuevo Pedido
                </button>
              </div>

              {/* CARDS DELIVERY */}
              {activeSessions.filter(s => s.type === 'delivery').length === 0 ? (
                <div className="p-6 text-center bg-white/60 rounded-2xl border border-dashed border-slate-300">
                  <ShoppingBag size={24} className="mx-auto text-slate-300 mb-2" />
                  <p className="text-xs font-bold text-slate-500">No hay pedidos para llevar o delivery activos</p>
                  <button
                    onClick={() => setIsCreatingDelivery(true)}
                    className="mt-2 text-xs font-black text-amber-600 hover:text-amber-700 underline cursor-pointer"
                  >
                    + Crear Pedido Express
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3.5 pb-28 md:pb-8">
                  {activeSessions.filter(s => s.type === 'delivery').map(session => {
                    const durationMinutes = session.createdAt 
                      ? Math.max(1, Math.floor((Date.now() - new Date(session.createdAt).getTime()) / 60000))
                      : null;

                    return (
                      <motion.button
                        key={session.id}
                        whileHover={{ y: -2, scale: 1.01 }}
                        whileTap={{ scale: 0.98 }}
                        onClick={() => {
                          setSelectedTable({ id: 'delivery-' + session.id, number: session.customerName || 'Llevar', status: 'occupied', capacity: 1 });
                        }}
                        className="bg-white border-2 border-amber-400 rounded-2xl p-3.5 shadow-sm hover:shadow-md transition-all flex flex-col justify-between text-left cursor-pointer group relative overflow-hidden"
                      >
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="bg-amber-100 text-amber-900 text-[10px] font-black uppercase px-2 py-0.5 rounded-lg flex items-center gap-1 shrink-0">
                              <ShoppingBag size={11} /> {session.deliveryType === 'pickup' ? 'LLEVAR' : 'DELIVERY'}
                            </span>
                            <span className="font-mono text-[10px] font-black text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded-md border border-slate-200 shrink-0">
                              #{session.orderNumber || session.id.slice(-4).toUpperCase()}
                            </span>
                          </div>
                          {durationMinutes !== null && (
                            <span className="text-[10px] font-extrabold text-slate-400 flex items-center gap-1 shrink-0">
                              <Clock size={10} /> {durationMinutes}m
                            </span>
                          )}
                        </div>

                        <div className="my-1.5">
                          <span className="text-sm font-black text-slate-900 block truncate group-hover:text-amber-600 transition-colors">
                            {session.customerName || 'Cliente sin nombre'}
                          </span>
                          {session.customerPhone && (
                            <span className="text-[11px] text-slate-500 font-extrabold flex items-center gap-1 mt-0.5">
                              <Phone size={10} /> {session.customerPhone}
                            </span>
                          )}
                        </div>

                        <div className="pt-2 mt-1 border-t border-slate-100 flex items-center justify-between text-xs">
                          <span className="font-black text-slate-900">
                            ${(session.totalAmount || session.totalUSD || 0).toFixed(2)}
                          </span>
                          <span className="text-[11px] font-extrabold text-amber-600 group-hover:translate-x-0.5 transition-transform flex items-center gap-1">
                            Ver Comanda <ChevronRight size={12} />
                          </span>
                        </div>
                      </motion.button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
          )}
        </div>
      </div>

      {/* Right: Management Panel - Integrated seamlessly into main view area keeping Sidebar & TopBar visible */}
      <AnimatePresence>
        {selectedTable && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="absolute inset-0 z-40 bg-[#F8F9FA] flex flex-col overflow-hidden"
          >
              <div className="p-2 sm:p-2.5 pt-[max(0.6rem,env(safe-area-inset-top))] border-b border-slate-200 bg-white flex items-center justify-between gap-2 shrink-0 z-10 shadow-xs overflow-x-auto">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <button 
                    onClick={() => {
                      setSelectedTable(null);
                      setFirstAccountName('');
                      setSelectedTableCrmClient(null);
                      setTableCrmSearch('');
                      setTableOpenClientMode('manual');
                    }}
                    className="p-1.5 sm:px-2.5 sm:py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl transition-colors text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0"
                    title="Volver"
                  >
                    <ArrowLeft size={16} />
                    <span>Atrás</span>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="font-extrabold text-xs sm:text-sm text-slate-950">
                      {selectedTable.id.startsWith('delivery-') ? `Llevar: ${selectedTable.number}` : formatTableLabel(selectedTable.number)}
                    </span>
                    {getSessionForTable(selectedTable.id)?.customerName && (
                      <span className="text-xs bg-indigo-50 text-indigo-800 font-extrabold px-2 py-0.5 rounded-lg border border-indigo-200/60 flex items-center gap-1 max-w-[165px]">
                        <span className="truncate">👤 {getSessionForTable(selectedTable.id).customerName}</span>
                        {getSessionForTable(selectedTable.id)?.clientId && (
                          <span className="text-[9px] bg-emerald-600 text-white px-1 py-0.2 rounded font-black uppercase shrink-0">
                            CRM
                          </span>
                        )}
                      </span>
                    )}
                  </div>

                  {/* Account pills directly in header bar for Phase 2 dine-in */}
                  {!selectedTable.id.startsWith('delivery-') && getSessionForTable(selectedTable.id) && (
                    <div className="flex items-center gap-1.5 overflow-x-auto py-0.5 scrollbar-none flex-1">
                      {(getSessionForTable(selectedTable.id)?.accounts || [{ id: 'default', name: 'Cuenta 1', status: 'active' }]).map((acc: any) => {
                        const isActive = activeAccountId === acc.id;
                        const isPaid = acc.status === 'paid';
                        return (
                          <button
                            key={acc.id}
                            disabled={isPaid}
                            onClick={() => setActiveAccountId(acc.id)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1 border shrink-0 ${
                              isActive
                                ? 'bg-black text-white border-black'
                                : isPaid 
                                  ? 'bg-slate-100 text-slate-400 border-slate-200 line-through cursor-not-allowed'
                                  : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-200'
                            }`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${isPaid ? 'bg-slate-300' : isActive ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                            <span>{acc.name}</span>
                          </button>
                        );
                      })}
                      <button 
                        onClick={() => setIsAddingAccount(true)}
                        className="text-[11px] bg-indigo-50 text-indigo-600 hover:bg-indigo-100 border border-indigo-100 px-2.5 py-1 rounded-lg font-bold flex items-center gap-0.5 shrink-0 cursor-pointer"
                        title="Agregar Persona"
                      >
                        <Plus size={12} /> Persona
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const s = getSessionForTable(selectedTable.id);
                          if (!s) return;
                          setPosTransferSession(s);
                          const firstOther = tables.find(t => t.id !== selectedTable.id);
                          setPosTargetTableId(firstOther?.id || '');
                          setPosTransferAction(firstOther && firstOther.status !== 'free' ? 'merge' : 'move');
                        }}
                        className="text-[11px] bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200 px-2.5 py-1 rounded-lg font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                        title="Mover o Unir Mesa"
                      >
                        <ArrowRightLeft size={12} /> Mover / Unir
                      </button>
                    </div>
                  )}
                </div>
              </div>

            {selectedTable.id.startsWith('delivery-') && (
              (() => {
                const session = getSessionForTable(selectedTable.id);
                if (!session) return null;
                return (
                  <div className="mx-3 sm:mx-6 mt-2 sm:mt-3 p-3 sm:p-3.5 bg-white border border-slate-200/90 rounded-2xl text-xs space-y-2.5 shrink-0 shadow-2xs">
                    {/* Header Row: Badge, Client, Status & Action */}
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-xl bg-slate-900 text-white flex items-center gap-1 shrink-0 shadow-2xs">
                          {session.deliveryType === 'pickup' ? '🛍️ Retiro en Local' : '🛵 Delivery'}
                        </span>
                        <div className="min-w-0">
                          <span className="font-black text-slate-900 text-xs sm:text-sm truncate block leading-tight">
                            {session.customerName || 'Cliente'}
                          </span>
                          {session.deliveryType === 'delivery' && (session as any).deliveryZoneName && (
                            <span className="text-[10px] text-slate-400 font-bold block truncate">
                              {(session as any).deliveryZoneName}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className={`px-2.5 py-1 rounded-xl text-[10px] font-black uppercase tracking-wider border ${
                          session.paymentStatus === 'validated' 
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200' 
                            : 'bg-slate-100 text-slate-700 border-slate-200'
                        }`}>
                          {session.paymentStatus === 'validated' ? '✓ Pagado' : 'Pendiente de Cobro'}
                        </span>

                        <button
                          type="button"
                          onClick={() => {
                            setIsEditingDeliveryInfo(session);
                            setEditCustomerName(session.customerName || '');
                            setEditDeliveryType(session.deliveryType || 'delivery');
                            setEditSelectedZoneId(session.deliveryZoneId || deliveryZones[0]?.id || '');
                            setEditDeliveryReference(session.deliveryReference || '');
                            setEditWhatsappLocation((session as any).whatsappLocation || (session as any).locationUrl || '');
                            setEditCustomerPhone(session.customerPhone || '');
                            setEditCustomerAddress(session.customerAddress || '');
                            setEditPaymentMethod(session.paymentMethod || 'Efectivo');
                            setEditPaymentReference(session.paymentReference || '');
                            setEditDeliveryReceiptImage((session as any).paymentReceiptImage || (session as any).payment?.receiptImage || null);
                          }}
                          className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-extrabold text-[11px] transition-colors flex items-center gap-1 cursor-pointer border border-slate-200/60"
                          title="Editar información"
                        >
                          ✏️ Editar
                        </button>

                        <button
                          type="button"
                          onClick={() => setIsDeliveryInfoCollapsed(!isDeliveryInfoCollapsed)}
                          className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl font-bold text-[11px] transition-colors cursor-pointer border border-slate-200/60"
                        >
                          {isDeliveryInfoCollapsed ? 'Ver ▼' : 'Ocultar ▲'}
                        </button>
                      </div>
                    </div>

                    {!isDeliveryInfoCollapsed ? (
                      <div className="pt-2.5 border-t border-slate-100 space-y-2 text-slate-700">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          {/* Teléfono */}
                          <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                            <span className="text-[9px] text-slate-400 uppercase font-black tracking-wider block">Teléfono / WhatsApp</span>
                            {session.customerPhone ? (
                              <a 
                                href={`https://wa.me/${session.customerPhone?.replace(/[^0-9+]/g, '')}`} 
                                target="_blank" 
                                rel="noreferrer"
                                className="font-bold text-emerald-700 hover:underline flex items-center gap-1 mt-0.5 text-xs"
                              >
                                <Phone size={12} className="text-emerald-600" />
                                {session.customerPhone}
                              </a>
                            ) : (
                              <span className="text-slate-400 text-xs italic">No registrado</span>
                            )}
                          </div>

                          {/* Dirección / Tarifa */}
                          <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                            <div className="flex justify-between items-center">
                              <span className="text-[9px] text-slate-400 uppercase font-black tracking-wider">
                                {session.deliveryType === 'delivery' ? 'Tarifa Envío' : 'Modalidad'}
                              </span>
                              {session.deliveryType === 'delivery' && (
                                <span className="text-[10px] font-black text-slate-900 font-mono">
                                  ${((session as any).deliveryFee || 0).toFixed(2)}
                                </span>
                              )}
                            </div>
                            <span className="font-bold text-slate-800 text-xs block mt-0.5 truncate">
                              {session.deliveryType === 'pickup' 
                                ? 'Retiro en Barra' 
                                : (session as any).deliveryZoneName || 'Envío a Domicilio'}
                            </span>
                          </div>

                          {/* Método Pago y GPS */}
                          <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100 flex items-center justify-between">
                            <div>
                              <span className="text-[9px] text-slate-400 uppercase font-black tracking-wider block">Método Previsto</span>
                              <span className="font-extrabold text-slate-900 text-xs uppercase block mt-0.5">
                                {session.paymentMethod || 'Por Cobrar'}
                              </span>
                            </div>

                            {(() => {
                              const safeMapUrl = sanitizeExternalHttpUrl(
                                (session as any).whatsappLocation || (session as any).locationUrl
                              );
                              return safeMapUrl ? (
                                <a 
                                  href={safeMapUrl} 
                                  target="_blank" 
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[10px] font-black text-indigo-700 bg-white hover:bg-indigo-50 border border-indigo-200 px-2 py-1 rounded-lg transition-colors cursor-pointer shadow-2xs"
                                >
                                  <Navigation size={11} className="-rotate-45 text-indigo-600" /> GPS
                                </a>
                              ) : null;
                            })()}
                          </div>
                        </div>

                        {session.customerAddress && session.deliveryType === 'delivery' && (
                          <div className="text-[11px] text-slate-600 bg-slate-50 px-2.5 py-1.5 rounded-xl border border-slate-100 flex items-center gap-1.5">
                            <MapPin size={12} className="text-rose-500 shrink-0" />
                            <span className="font-medium truncate">{session.customerAddress}</span>
                            {(session as any).deliveryReference && (
                              <span className="text-slate-400 italic shrink-0">({(session as any).deliveryReference})</span>
                            )}
                          </div>
                        )}

                        {((session as any).paymentReceiptImage || (session as any).payment?.receiptImage) && (
                          <div className="pt-1 border-t border-slate-100 flex items-center justify-between">
                            <span className="text-[9px] text-slate-400 uppercase font-bold">Comprobante Registrado</span>
                            <button
                              type="button"
                              onClick={() => setViewingReceiptModal((session as any).paymentReceiptImage || (session as any).payment?.receiptImage)}
                              className="inline-flex items-center gap-1 text-[10px] font-extrabold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-2 py-0.5 rounded-lg transition-colors cursor-pointer"
                            >
                              📷 Ver Comprobante
                            </button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="text-[11px] text-slate-600 flex items-center justify-between font-medium">
                        <span className="truncate max-w-[240px]">
                          <strong>{session.customerName}</strong> • {session.deliveryType === 'pickup' ? '🛍️ Retiro' : '🛵 Delivery'} ({session.paymentMethod || 'Por Cobrar'})
                        </span>
                        <span className="text-slate-500 font-bold shrink-0">
                          {session.customerAddress ? '📍 Con Dirección' : 'Sin Dirección'}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })()
            )}

            {!getSessionForTable(selectedTable.id) ? (
              <div className="flex-1 overflow-y-auto bg-[#F8F9FA] flex flex-col items-center justify-start sm:justify-center p-3.5 sm:p-6">
                <div className="w-full max-w-lg bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 sm:p-8 space-y-5">
                  {/* Stepper Header Pill */}
                  <div className="flex items-center justify-between border-b border-slate-100 pb-5">
                    <div className="flex items-center gap-2.5">
                      <span className="w-8 h-8 rounded-xl bg-black text-white text-xs font-black flex items-center justify-center shadow-sm">1</span>
                      <div>
                        <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-900">Fase 1 de 2: Apertura</h4>
                        <p className="text-[11px] text-slate-400">Titular y apertura de comanda</p>
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="text-xs font-black bg-emerald-100 text-emerald-800 px-3 py-1 rounded-full uppercase tracking-wider">
                        {formatTableLabel(selectedTable.number)} Libre
                      </span>
                    </div>
                  </div>

                  {/* Header / Intro */}
                  <div className="text-center sm:text-left space-y-1.5">
                    <h2 className="text-2xl sm:text-3xl font-black text-slate-950 tracking-tight">
                      ¿A nombre de quién abrimos la mesa?
                    </h2>
                    <p className="text-slate-500 text-xs sm:text-sm font-medium leading-relaxed">
                      Ingresa el nombre del cliente o titular para registrar la apertura de <strong>{formatTableLabel(selectedTable.number)}</strong> y pasar a cargar platos y bebidas.
                    </p>
                  </div>

                  {/* Mode Toggle: CRM Client vs Quick Name */}
                  <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-2xl border border-slate-200/60">
                    <button
                      type="button"
                      onClick={() => setTableOpenClientMode('crm')}
                      className={`py-2.5 px-3 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                        tableOpenClientMode === 'crm'
                          ? 'bg-black text-white shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <UserCheck size={14} />
                      <span>Elegir del CRM ({clients.length})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTableOpenClientMode('manual')}
                      className={`py-2.5 px-3 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                        tableOpenClientMode === 'manual'
                          ? 'bg-black text-white shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <span>✏️ Nombre Rápido</span>
                    </button>
                  </div>

                  {tableOpenClientMode === 'crm' ? (
                    <div className="space-y-3">
                      {selectedTableCrmClient ? (
                        <div className="p-4 bg-emerald-50 border-2 border-emerald-500/40 rounded-2xl flex items-start justify-between gap-3">
                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[10px] font-black uppercase tracking-wider bg-emerald-600 text-white px-2 py-0.5 rounded-md">
                                ✓ Vinculado al CRM
                              </span>
                              {(selectedTableCrmClient.creditBalance || 0) > 0 && (
                                <span className="text-[10px] font-black bg-white text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-md">
                                  Saldo a Favor: {formatPrice(selectedTableCrmClient.creditBalance)}
                                </span>
                              )}
                              {(selectedTableCrmClient.debt || 0) > 0 && (
                                <span className="text-[10px] font-black bg-rose-100 text-rose-700 px-2 py-0.5 rounded-md">
                                  Deuda: {formatPrice(selectedTableCrmClient.debt)}
                                </span>
                              )}
                            </div>
                            <h4 className="font-black text-base text-slate-900 truncate">{selectedTableCrmClient.name}</h4>
                            <p className="text-xs text-slate-600 font-medium">
                              {selectedTableCrmClient.phone || 'Sin teléfono'}
                              {selectedTableCrmClient.cedula ? ` · CI/RIF: ${selectedTableCrmClient.cedula}` : ''}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedTableCrmClient(null);
                              setFirstAccountName('');
                            }}
                            className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-emerald-200 text-xs font-extrabold text-slate-700 cursor-pointer shrink-0"
                          >
                            Cambiar
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="relative">
                            <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                              type="text"
                              value={tableCrmSearch}
                              onChange={e => setTableCrmSearch(e.target.value)}
                              placeholder="Buscar cliente por nombre, teléfono o cédula..."
                              autoFocus
                              className="w-full bg-slate-50 border-2 border-slate-200 focus:border-black rounded-2xl py-3.5 pl-11 pr-10 outline-none font-bold text-sm text-slate-900 placeholder:text-slate-400 transition-all focus:bg-white"
                            />
                            {tableCrmSearch && (
                              <button
                                type="button"
                                onClick={() => setTableCrmSearch('')}
                                className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-black cursor-pointer"
                              >
                                <X size={14} />
                              </button>
                            )}
                          </div>

                          <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
                            {filteredTableCrmClients.map(client => (
                              <button
                                key={client.id}
                                type="button"
                                onClick={() => {
                                  setSelectedTableCrmClient(client);
                                  setFirstAccountName(client.name || '');
                                }}
                                className="w-full text-left p-3 rounded-2xl bg-slate-50 hover:bg-emerald-50/70 border border-slate-200 hover:border-emerald-400 transition-all flex items-center justify-between gap-2 cursor-pointer"
                              >
                                <div className="min-w-0">
                                  <span className="font-extrabold text-sm text-slate-900 block truncate">
                                    👤 {client.name}
                                  </span>
                                  <span className="text-[11px] text-slate-500 font-medium block truncate">
                                    {client.phone || 'Sin tlf'}{client.cedula ? ` · CI: ${client.cedula}` : ''}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {(client.creditBalance || 0) > 0 && (
                                    <span className="text-[10px] font-black bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-lg">
                                      +{formatPrice(client.creditBalance)}
                                    </span>
                                  )}
                                  <span className="text-[10px] font-black bg-black text-white px-2.5 py-1 rounded-lg">
                                    Seleccionar
                                  </span>
                                </div>
                              </button>
                            ))}
                            {filteredTableCrmClients.length === 0 && (
                              <div className="text-center py-6 bg-slate-50 rounded-2xl border border-dashed border-slate-200 text-xs text-slate-500">
                                No se encontraron clientes registrados en el CRM.{' '}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setTableOpenClientMode('manual');
                                    if (tableCrmSearch.trim()) setFirstAccountName(tableCrmSearch.trim());
                                  }}
                                  className="text-black font-black underline cursor-pointer ml-1"
                                >
                                  Usar nombre rápido
                                </button>
                              </div>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <label className="block text-[11px] font-black uppercase tracking-wider text-slate-500">
                        Nombre del Cliente / Titular de la Mesa <span className="text-rose-500">*</span>
                      </label>
                      {selectedTableCrmClient && (
                        <div className="flex items-center justify-between bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 text-xs">
                          <span className="font-extrabold text-emerald-900">
                            ✓ Factura vinculada a CRM: {selectedTableCrmClient.name}
                          </span>
                          <button
                            type="button"
                            onClick={() => setSelectedTableCrmClient(null)}
                            className="text-[11px] font-black text-slate-600 hover:text-black cursor-pointer"
                          >
                            Desvincular
                          </button>
                        </div>
                      )}
                      <div className="relative">
                        <input 
                          type="text" 
                          value={firstAccountName}
                          onChange={e => {
                            setFirstAccountName(e.target.value);
                            if (selectedTableCrmClient && e.target.value !== selectedTableCrmClient.name) {
                              setSelectedTableCrmClient(null);
                            }
                          }}
                          placeholder="Ej. Juan Pérez / Familia Gómez / Salón"
                          autoFocus
                          className="w-full bg-slate-50 border-2 border-slate-200 focus:border-black rounded-2xl p-4 sm:p-5 outline-none font-bold text-base sm:text-lg text-slate-900 placeholder:text-slate-400 transition-all shadow-inner focus:bg-white pr-12"
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && (selectedTableCrmClient?.name || firstAccountName.trim()) && !isSubmittingStartSession) {
                              startSession(selectedTable);
                            }
                          }}
                        />
                        {firstAccountName && (
                          <button
                            type="button"
                            onClick={() => {
                              setFirstAccountName('');
                              setSelectedTableCrmClient(null);
                            }}
                            className="absolute right-4 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-black rounded-full hover:bg-slate-200 transition-all cursor-pointer"
                          >
                            <X size={16} />
                          </button>
                        )}
                      </div>

                      {matchingManualCrmClients.length > 0 && (
                        <div className="space-y-1.5 bg-emerald-50/70 border border-emerald-200 rounded-2xl p-2.5">
                          <span className="text-[10px] font-black uppercase tracking-wider text-emerald-800 block">
                            Coincidencias en CRM (clic para vincular):
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {matchingManualCrmClients.map(c => (
                              <button
                                key={c.id}
                                type="button"
                                onClick={() => {
                                  setSelectedTableCrmClient(c);
                                  setFirstAccountName(c.name || '');
                                }}
                                className="text-xs bg-white hover:bg-emerald-600 hover:text-white text-emerald-900 px-2.5 py-1 rounded-xl font-extrabold border border-emerald-300 transition-all cursor-pointer"
                              >
                                👤 {c.name}{c.cedula ? ` (${c.cedula})` : ''}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Quick Suggestion Chips */}
                      <div className="space-y-1.5 pt-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                          Sugerencias rápidas de 1 toque:
                        </span>
                        <div className="flex flex-wrap gap-2">
                          {[
                            'Cliente en Salón',
                            formatTableLabel(selectedTable.number),
                            'Invitados Especiales',
                            'Familia',
                            'Barra'
                          ].map((suggestion) => (
                            <button
                              key={suggestion}
                              type="button"
                              onClick={() => {
                                setSelectedTableCrmClient(null);
                                setFirstAccountName(suggestion);
                              }}
                              className="text-xs bg-slate-100 hover:bg-black hover:text-white text-slate-700 px-3 py-1.5 rounded-xl font-bold transition-all border border-slate-200/60 active:scale-95 cursor-pointer"
                            >
                              ⚡ {suggestion}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Guest Count Selector */}
                  <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3.5 flex items-center justify-between gap-3">
                    <div>
                      <span className="text-xs font-black text-slate-900 block">Nº de Personas (Comensales)</span>
                      <span className="text-[10px] text-slate-500 font-medium">Capacidad sugerida: {selectedTable.capacity || 4} pers.</span>
                    </div>
                    <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-xl p-1">
                      <button
                        type="button"
                        onClick={() => setOpeningGuestCount(prev => Math.max(1, prev - 1))}
                        className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 font-black text-slate-800 flex items-center justify-center cursor-pointer"
                      >
                        -
                      </button>
                      <NumericInput
                        allowDecimal={false}
                        min="1"
                        max="50"
                        value={openingGuestCount}
                        onChange={e => setOpeningGuestCount(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
                        className="w-10 text-center font-black text-sm text-slate-900 outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setOpeningGuestCount(prev => Math.min(50, prev + 1))}
                        className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 font-black text-slate-800 flex items-center justify-center cursor-pointer"
                      >
                        +
                      </button>
                    </div>
                  </div>

                  {/* Server / Waiter info banner */}
                  <div className="bg-slate-50 border border-slate-200/70 rounded-2xl p-3.5 flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2 text-slate-600 font-medium">
                      <span className="text-base">👤</span>
                      <span>Atendido por: <strong className="text-slate-900">{currentUser?.name || localStorage.getItem('demo_user_name') || 'Mesero'}</strong></span>
                    </div>
                    <span className="text-[10px] bg-slate-200 text-slate-700 font-extrabold px-2 py-0.5 rounded-md uppercase tracking-wider">
                      Turno Activo
                    </span>
                  </div>

                  {/* Actions */}
                  <div className="space-y-3 pt-2">
                    <button 
                      onClick={() => startSession(selectedTable)}
                      disabled={!(selectedTableCrmClient?.name || firstAccountName.trim()) || isSubmittingStartSession}
                      className={`w-full p-4 sm:p-5 rounded-2xl font-black text-sm sm:text-base transition-all flex justify-center items-center gap-2 shadow-xl ${
                        (selectedTableCrmClient?.name || firstAccountName.trim()) && !isSubmittingStartSession
                          ? 'bg-black text-white hover:bg-slate-800 hover:scale-[1.01] active:scale-[0.99] cursor-pointer shadow-black/20' 
                          : 'bg-slate-200 text-slate-400 cursor-not-allowed shadow-none'
                      }`}
                    >
                      {isSubmittingStartSession ? (
                        <span>Abriendo Mesa...</span>
                      ) : (
                        <>
                          <span>Continuar a Fase 2: Cargar Comanda</span>
                          <ChevronRight size={18} />
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTable(null);
                        setFirstAccountName('');
                        setSelectedTableCrmClient(null);
                        setTableCrmSearch('');
                        setTableOpenClientMode('manual');
                      }}
                      className="w-full text-slate-500 hover:text-slate-900 p-3 rounded-xl font-bold text-xs uppercase tracking-wider transition-colors flex justify-center items-center gap-1.5 cursor-pointer"
                    >
                      ← Cancelar y Volver al Salón
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex-1 flex flex-col overflow-hidden">
                <div className="flex px-4 border-b border-slate-100 items-center justify-between shrink-0 bg-white">
                  <div className="flex gap-6">
                    <button 
                      onClick={() => setActiveTab('menu')} 
                      className={`py-3 px-1.5 font-bold text-xs sm:text-sm tracking-wider uppercase transition-colors relative ${
                        activeTab === 'menu' ? 'text-black' : 'text-slate-400 hover:text-black'
                      }`}
                    >
                      Menú
                      {activeTab === 'menu' && (
                        <span className="absolute bottom-0 left-0 w-full h-0.5 bg-black rounded-full" />
                      )}
                    </button>
                    <button 
                      onClick={() => setActiveTab('bill')} 
                      className={`py-3 px-1.5 font-bold text-xs sm:text-sm tracking-wider uppercase transition-colors relative ${
                        activeTab === 'bill' ? 'text-black' : 'text-slate-400 hover:text-black'
                      }`}
                    >
                      Ver Comanda ({activeOrders.length})
                      {activeTab === 'bill' && (
                        <span className="absolute bottom-0 left-0 w-full h-0.5 bg-black rounded-full" />
                      )}
                    </button>
                  </div>
                </div>
                
                {activeTab === 'menu' ? (
                  <>
                    {/* Menu Browser with Search */}
                    <div className="p-2 sm:p-3 border-b border-slate-50 shrink-0 space-y-2 bg-slate-50/40">
                      <div className="flex items-center gap-2">
                        <div className="flex-1 overflow-x-auto flex gap-2 pb-1 scrollbar-none items-center">
                          {categories.map(cat => (
                            <button 
                              key={cat}
                              onClick={() => setCategory(cat)}
                              className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-all ${
                                category === cat ? 'bg-black text-white scale-[1.01]' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                              }`}
                            >
                              {cat}
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowMenuSearch(!showMenuSearch)}
                          className={`p-2 rounded-xl text-xs font-bold flex items-center gap-1 transition-colors shrink-0 cursor-pointer ${
                            showMenuSearch || menuSearch ? 'bg-black text-white' : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                          }`}
                          title="Buscar plato"
                        >
                          <Search size={14} />
                        </button>
                      </div>

                      {(showMenuSearch || menuSearch) && (
                        <div className="relative pt-1">
                          <Search size={14} className="absolute left-3 top-3.5 text-slate-400" />
                          <input
                            type="text"
                            placeholder="Buscar plato o bebida..."
                            value={menuSearch}
                            onChange={(e) => setMenuSearch(e.target.value)}
                            autoFocus
                            className="w-full pl-9 pr-8 py-1.5 bg-white border border-slate-200 rounded-xl text-xs focus:outline-none focus:border-black placeholder-slate-400 font-medium"
                          />
                          <button 
                            type="button"
                            onClick={() => { setMenuSearch(''); setShowMenuSearch(false); }}
                            className="absolute right-2.5 top-3 text-slate-400 hover:text-black cursor-pointer"
                          >
                            <X size={14} />
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="flex-1 overflow-y-auto min-h-0 p-2.5 sm:p-4 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2.5 sm:gap-4 content-start pb-6 sm:pb-6">
                      {filteredMenu.map(item => {
                        const stockAlert = getMenuItemStockAlert(item, ingredients);
                        const isOutOfStock = stockAlert.status === 'out_of_stock';
                        return (
                          <button
                            key={item.id}
                            disabled={isOutOfStock}
                            onClick={() => { 
                              setSelectedItem(item); 
                              const firstAvailable = item.variants && item.variants.length > 0
                                ? (item.variants.find(v => getVariantStockAlert(item, v, ingredients).status !== 'out_of_stock') || item.variants[0])
                                : null;
                              setSelectedVariant(firstAvailable); 
                              setModalQty(1); 
                              setExcludedIds([]); 
                              setExtraNote(''); 
                              setSelectedExtras([]); 
                              setSelectedCustomChoices({}); 
                            }}
                            className={`group border border-slate-100 hover:border-black rounded-2xl p-2 sm:p-3 text-left transition-all duration-200 flex flex-col hover:shadow-md bg-white relative ${
                              isOutOfStock ? 'opacity-55 cursor-not-allowed' : ''
                            }`}
                          >
                            <div className="aspect-[16/10] sm:aspect-[4/3] bg-slate-50 rounded-xl mb-2 overflow-hidden w-full relative">
                              <img src={resolveMenuItemImage(item)} alt={item.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                              
                              {/* Custom tags badges overlay */}
                              {item.alerts && item.alerts.length > 0 && (
                                <div className="absolute bottom-1.5 left-1.5 right-1.5 flex flex-wrap gap-1 z-10">
                                  {item.alerts.map(tagId => {
                                    const labelMap: { [key: string]: string } = {
                                      'Spicy': '🌶️',
                                      'Gluten-Free': '🌾',
                                      'Lactose-Free': '🥛',
                                      'Vegan': '🌱',
                                      'Vegetarian': '🥗',
                                      'Popular': '🔥',
                                      'New': '✨',
                                      'Slow-Prep': '⏳',
                                      'Chef-Special': '⭐'
                                    };
                                    const labelTitle: { [key: string]: string } = {
                                      'Spicy': 'Picante',
                                      'Gluten-Free': 'Sin Gluten',
                                      'Lactose-Free': 'Sin Lactosa',
                                      'Vegan': 'Vegano',
                                      'Vegetarian': 'Vegetariano',
                                      'Popular': 'Más Vendido',
                                      'New': 'Nuevo',
                                      'Slow-Prep': 'Prep. Lenta',
                                      'Chef-Special': 'Recomendado'
                                    };
                                    return (
                                      <span key={tagId} title={labelTitle[tagId] || tagId} className="px-1 py-0.5 bg-black/85 backdrop-blur text-white text-[9px] font-bold rounded-md">
                                        {labelMap[tagId] || tagId}
                                      </span>
                                    );
                                  })}
                                </div>
                              )}

                              {isOutOfStock && (
                                <div className="absolute inset-0 bg-rose-950/60 backdrop-blur-[1px] flex items-center justify-center">
                                  <span className="bg-white/95 px-2 py-0.5 text-[8px] sm:text-[9px] font-black text-rose-600 rounded-lg shadow-sm tracking-wider uppercase">
                                    Agotado 🚫
                                  </span>
                                </div>
                              )}
                            </div>

                            {/* Inventory status helper text */}
                            {stockAlert.status !== 'available' && (
                              <span className={`text-[8px] sm:text-[9px] font-extrabold uppercase tracking-wider mb-0.5 block ${
                                isOutOfStock ? 'text-rose-500' : 'text-amber-500 animate-pulse'
                              }`}>
                                {stockAlert.text}
                              </span>
                            )}
                            
                            <h5 className="font-extrabold text-xs sm:text-sm text-slate-900 tracking-tight leading-tight line-clamp-2 w-full mb-1 min-h-[2rem] flex items-center">{item.name}</h5>

                            {item.isCustomizable && item.customGroups && item.customGroups.length > 0 && (
                              <span className="inline-flex items-center gap-1 text-[9px] font-black text-emerald-800 bg-emerald-50 border border-emerald-200/80 px-1.5 py-0.5 rounded-md mb-1">
                                🛠️ Armable ({item.customGroups.length} {item.customGroups.length === 1 ? 'paso' : 'pasos'})
                              </span>
                            )}
                            
                            {item.variants && item.variants.length > 0 ? (
                              <div className="flex flex-col w-full mt-auto pt-1 border-t border-slate-50">
                                <div className="flex items-center justify-between text-[9px] font-black text-indigo-700 bg-indigo-50/80 px-1.5 py-0.5 rounded-md mb-0.5">
                                  <span>📏 {item.variants.length} Opciones</span>
                                  <span>Desde {formatPrice(Math.min(...item.variants.map(v => v.price)))}</span>
                                </div>
                                <div className="flex items-baseline justify-between gap-1">
                                  <span className="text-xs sm:text-sm text-slate-950 font-black">{formatPrice(Math.min(...item.variants.map(v => v.price)))}</span>
                                  <span className="text-[9px] sm:text-[10px] text-slate-400 font-bold">{formatBs(toBolivares(Math.min(...item.variants.map(v => v.price))))}</span>
                                </div>
                              </div>
                            ) : (
                              <div className="flex items-baseline justify-between gap-1 mt-auto w-full pt-1 border-t border-slate-50">
                                <span className="text-xs sm:text-sm text-slate-950 font-black">{formatPrice(item.price)}</span>
                                <span className="text-[9px] sm:text-[10px] text-slate-400 font-bold">{formatBs(toBolivares(item.price))}</span>
                              </div>
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {/* Cart / Order Summary */}
                    {cart.length > 0 && (
                      <div className="p-3 sm:p-4 bg-white border-t border-slate-200 shrink-0 z-20 shadow-[0_-8px_25px_rgba(0,0,0,0.08)] pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-3.5">
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="text-xs font-black text-slate-800 uppercase tracking-wider">Nuevo Pedido</span>
                          <span className="text-[10px] bg-slate-900 text-white font-black px-2 py-0.5 rounded-full">{cart.length} {cart.length === 1 ? 'ítem' : 'ítems'}</span>
                        </div>
                        
                        <div className="space-y-1.5 max-h-24 sm:max-h-32 overflow-y-auto mb-2 border-b border-slate-100 pb-2">
                          {cart.map((entry, index) => (
                            <div key={index} className="flex items-start justify-between text-xs group gap-2">
                              <span className="text-slate-500 block min-w-0">
                                <span className="font-bold text-black">{entry.qty}x</span> <span className="font-semibold text-slate-800">{entry.item.name}</span>
                                {entry.selectedVariant && (
                                  <span className="ml-1.5 inline-block text-[9px] bg-indigo-50 text-indigo-900 border border-indigo-200/80 font-black px-1.5 py-0.2 rounded-md uppercase tracking-wide">
                                    {entry.selectedVariant.name}
                                  </span>
                                )}
                                
                                {/* Selected Custom Dish Options list */}
                                {entry.selectedCustomOptions && entry.selectedCustomOptions.length > 0 && (
                                  <div className="flex flex-wrap gap-1 mt-0.5">
                                    {entry.selectedCustomOptions.map((opt, oIdx) => (
                                      <span key={oIdx} className="text-[8px] bg-emerald-50 border border-emerald-200/80 text-emerald-800 px-1.5 py-0.5 rounded font-black uppercase tracking-wide">
                                        {opt.groupName}: {opt.name}{opt.price > 0 ? ` (+${formatPrice(opt.price)})` : ''}
                                      </span>
                                    ))}
                                  </div>
                                )}

                                {/* Selected Extras list */}
                                {entry.selectedExtras && entry.selectedExtras.length > 0 && (
                                  <div className="flex flex-wrap gap-1 mt-0.5">
                                    {entry.selectedExtras.map((extra, eIdx) => (
                                      <span key={eIdx} className="text-[8px] bg-indigo-50 border border-indigo-100/30 text-indigo-700 px-1.5 py-0.5 rounded font-black uppercase tracking-wide">
                                        + {extra.name}
                                      </span>
                                    ))}
                                  </div>
                                )}

                                {entry.excludedIngredientIds && entry.excludedIngredientIds.length > 0 && (
                                  <span className="flex flex-wrap gap-1 mt-0.5">
                                    {entry.excludedIngredientIds.map(id => {
                                      const ing = ingredients.find(i => i.id === id);
                                      if (!ing) return null;
                                      return (
                                        <span key={id} className="text-[8px] bg-rose-50 text-rose-600 font-extrabold px-1.5 py-0.5 rounded border border-rose-100 uppercase tracking-wide">
                                          Sin {ing.name}
                                        </span>
                                      );
                                    })}
                                  </span>
                                )}
                                {entry.note && (
                                  <span className="block text-[9px] text-amber-600 italic mt-0.5">"{entry.note}"</span>
                                )}
                              </span>
                              <div className="flex items-center gap-2 flex-shrink-0">
                                <span className="font-mono text-[11px] font-bold text-slate-900">${(getCartEntryPrice(entry) * entry.qty).toFixed(2)}</span>
                                <button
                                  type="button"
                                  onClick={() => setCart(cart.filter((_, i) => i !== index))}
                                  className="text-rose-400 hover:text-rose-600 p-1 rounded-lg transition-colors cursor-pointer"
                                  title="Eliminar"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>

                        <div className="flex items-center justify-between mb-2.5 pt-0.5">
                          <span className="font-bold text-xs text-slate-700">Total a Enviar ({activeCurrency})</span>
                          <div className="text-right flex items-baseline gap-1.5">
                            <span className="text-base sm:text-lg font-black text-slate-950">{formatPrice(cart.reduce((acc, c) => acc + getCartEntryPrice(c) * c.qty, 0))}</span>
                            <span className="text-[11px] sm:text-xs text-slate-400 font-bold">{formatBs(toBolivares(cart.reduce((acc, c) => acc + getCartEntryPrice(c) * c.qty, 0)))}</span>
                          </div>
                        </div>

                        <button 
                          disabled={cart.length === 0 || isSendingOrder}
                          onClick={sendOrder}
                          className={`w-full text-white py-3 px-4 rounded-xl text-sm font-black transition-all flex items-center justify-center gap-2 cursor-pointer shadow-lg active:scale-95 ${
                            cart.length > 0 && !isSendingOrder
                              ? 'bg-black hover:bg-slate-800 shadow-black/10' 
                              : 'bg-slate-200 text-slate-400 cursor-not-allowed shadow-none'
                          }`}
                        >
                          <ShoppingBag size={16} />
                          {isSendingOrder ? 'Enviando a Cocina...' : 'Enviar a Cocina'}
                        </button>
                      </div>
                    )}

                    {/* Quick navigation to bill when cart is empty but table has active consumption */}
                    {cart.length === 0 && activeOrders.length > 0 && (
                      <div className="p-3 sm:p-3.5 bg-white border-t border-slate-100 shrink-0 flex items-center justify-between gap-3 shadow-[0_-4px_15px_rgba(0,0,0,0.05)] z-20 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-3">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                          <span className="text-xs font-bold text-slate-700 truncate">
                            {activeOrders.length} {activeOrders.length === 1 ? 'ítem comandado' : 'ítems comandados'}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveTab('bill')}
                          className="bg-black hover:bg-slate-800 text-white px-4 py-2.5 rounded-xl text-xs font-black flex items-center gap-1.5 shadow-sm active:scale-95 transition-all shrink-0 cursor-pointer"
                        >
                          <Receipt size={14} />
                          Ver Cuenta y Cobrar →
                        </button>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="flex-1 flex flex-col relative bg-slate-50 overflow-hidden min-h-0">
                    <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 min-h-0 pb-6 sm:pb-6">
                      <div className="bg-white rounded-2xl p-4 shadow-sm border border-slate-100 mb-4">
                        <h4 className="font-bold text-xs sm:text-sm mb-3 flex items-center justify-between uppercase tracking-wider text-slate-800">
                          <div className="flex items-center gap-2">
                            <span>Items Registrados</span>
                            <span className="text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-md text-[10px] font-black">{activeOrders.length}</span>
                          </div>
                          {activeOrders.length > 0 && (
                            <button
                              type="button"
                              onClick={handlePrintKitchenTicketForSession}
                              className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-amber-400 rounded-xl text-[11px] font-black flex items-center gap-1.5 transition-all cursor-pointer shadow-xs"
                              title="Reimprimir comanda para cocina"
                            >
                              <Printer size={13} />
                              <span>Imprimir Comanda Cocina</span>
                            </button>
                          )}
                        </h4>
                        <div className="space-y-3">
                          {activeOrders.map(order => {
                            const itemPrice = order.price !== undefined ? order.price : (menu.find(m => m.name === order.itemName)?.price || 0);
                            const menuItem = menu.find(m => m.id === order.menuItemId || m.name === order.itemName);
                            const prepTime = menuItem?.preparationTime;
                            const orderElapsed = order.timestamp ? Math.max(0, Math.floor((Date.now() - new Date(order.timestamp).getTime()) / 60000)) : 0;
                            const isDelayed = prepTime && orderElapsed > prepTime && (order.status === 'pending' || order.status === 'preparing');
                            return (
                            <div key={order.id} className={`flex justify-between items-start text-xs sm:text-sm border-b border-slate-50 pb-2.5 last:border-0 last:pb-0 p-1.5 rounded-lg transition-colors ${isDelayed ? 'bg-rose-50/60 border-rose-100' : ''}`}>
                              <div className="flex flex-col flex-1 pr-2">
                                <span className="font-semibold text-slate-900"><span className="font-bold text-black">{order.quantity}x</span> {order.itemName}</span>
                                
                                {/* Custom Dish Options Pills */}
                                {Array.isArray(order.customOptions) && order.customOptions.length > 0 && (
                                  <div className="flex flex-wrap gap-1 mt-1">
                                    {order.customOptions.map((co: any, coIdx: number) => (
                                      <span key={coIdx} className="text-[8px] bg-emerald-50 text-emerald-800 font-extrabold px-1.5 py-0.5 rounded border border-emerald-200/80 uppercase tracking-wide">
                                        🛠️ {co.groupName}: {co.name}
                                      </span>
                                    ))}
                                  </div>
                                )}

                                {/* Paid / Added Extras Pills */}
                                {Array.isArray(order.extras) && order.extras.length > 0 && (
                                  <div className="flex flex-wrap gap-1 mt-1">
                                    {order.extras.map((ex: any, exIdx: number) => (
                                      <span key={exIdx} className="text-[8px] bg-indigo-50 text-indigo-800 font-extrabold px-1.5 py-0.5 rounded border border-indigo-200/80 uppercase tracking-wide">
                                        + {ex.name}{Number(ex.price) > 0 ? ` (${formatPrice(ex.price)})` : ''}
                                      </span>
                                    ))}
                                  </div>
                                )}

                                {/* Excluded Ingredients Pills */}
                                {order.excludedIngredientIds && order.excludedIngredientIds.length > 0 && (
                                  <div className="flex flex-wrap gap-1 mt-1">
                                    {order.excludedIngredientIds.map((id: string) => {
                                      const ing = ingredients.find(i => i.id === id);
                                      if (!ing) return null;
                                      return (
                                        <span key={id} className="text-[8px] bg-rose-50 text-rose-600 font-extrabold px-1.5 py-0.5 rounded border border-rose-100 uppercase tracking-wide">
                                          Sin {ing.name}
                                        </span>
                                      );
                                    })}
                                  </div>
                                )}

                                {/* Seat & Course Badges */}
                                <div className="flex flex-wrap items-center gap-1 mt-1">
                                  {!isDeliveryOrTakeoutSession && order.seatNumber && (
                                    <span className="text-[8px] bg-slate-900 text-white font-black px-1.5 py-0.5 rounded">
                                      💺 Asiento {order.seatNumber}
                                    </span>
                                  )}
                                  {order.course && (
                                    <span className="text-[8px] bg-indigo-100 text-indigo-900 font-bold px-1.5 py-0.5 rounded capitalize">
                                      {order.course === 'starter' ? '🥗 Entrada' : order.course === 'dessert' ? '🍰 Postre' : order.course === 'beverage' ? '🍹 Bebida' : '🥩 Fuerte'}
                                    </span>
                                  )}
                                  {order.courseStatus === 'hold' && (
                                    <span className="text-[8px] bg-amber-100 text-amber-900 font-black px-1.5 py-0.5 rounded border border-amber-300">
                                      ⏳ En Espera
                                    </span>
                                  )}
                                </div>

                                {/* Special Instructions / Note */}
                                {order.note && (
                                  <span className="text-[10px] text-amber-600 italic mt-1 font-medium bg-amber-50/50 border border-amber-100/40 rounded px-1.5 py-0.5 self-start">
                                    " {order.note} "
                                  </span>
                                )}

                                <div className="flex items-center gap-2 mt-2">
                                  <span className={`text-[8px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider ${
                                    order.status === 'ready' 
                                      ? 'bg-emerald-100 text-emerald-800' 
                                      : order.status === 'preparing'
                                        ? 'bg-indigo-100 text-indigo-800'
                                        : order.status === 'delivered'
                                          ? 'bg-slate-100 text-slate-500'
                                          : order.status === 'enviado'
                                            ? 'bg-amber-100 text-amber-900 font-extrabold border border-amber-200/80'
                                            : 'bg-slate-100 text-slate-600'
                                  }`}>
                                    {order.status === 'ready' ? 'Listo 🔔' : order.status === 'preparing' ? 'En cocina 🍳' : order.status === 'delivered' ? 'Entregado ✓' : order.status === 'enviado' ? 'Impreso / Enviado 🖨️' : 'Pendiente ⏳'}
                                  </span>

                                  {prepTime ? (
                                    <span className={`text-[8px] font-bold px-1.5 py-0.5 rounded flex items-center gap-0.5 ${
                                      isDelayed 
                                        ? 'bg-rose-100 text-rose-700 border border-rose-300 animate-pulse' 
                                        : 'bg-emerald-50 text-emerald-700 border border-emerald-100'
                                    }`}>
                                      ⏱️ Est. {prepTime}m{orderElapsed > 0 && order.status !== 'delivered' && order.status !== 'ready' ? ` · ${orderElapsed}m` : ''}
                                    </span>
                                  ) : null}

                                  {isDelayed && (
                                    <span className="text-[8px] font-black px-1.5 py-0.5 rounded bg-rose-600 text-white animate-pulse">
                                      ⚠️ Retrasado (+{orderElapsed - prepTime}m)
                                    </span>
                                  )}

                                  {order.status !== 'delivered' && (
                                    <div className="flex items-center gap-1">
                                      {order.status !== 'ready' && (
                                        <button
                                          onClick={async () => {
                                            try {
                                              if (!selectedTable) return;
                                              const tableSession = getSessionForTable(selectedTable.id);
                                              if (!tableSession) return;
                                              await updateDoc(doc(db, 'sessions', tableSession.id, 'accounts', activeAccountId, 'orders', order.id), {
                                                status: 'ready'
                                              });
                                            } catch (err) {
                                              console.error("Error marking as ready:", err);
                                            }
                                          }}
                                          className="text-[8px] bg-blue-600 hover:bg-blue-700 text-white font-black px-1.5 py-0.5 rounded shadow-sm hover:scale-105 transition-all flex items-center gap-1 cursor-pointer"
                                          title="Cambiar estado a Listo"
                                        >
                                          <Check size={9} /> Listo 🔔
                                        </button>
                                      )}
                                      <button
                                        onClick={async () => {
                                          try {
                                            if (!selectedTable) return;
                                            const tableSession = getSessionForTable(selectedTable.id);
                                            if (!tableSession) return;
                                            await updateDoc(doc(db, 'sessions', tableSession.id, 'accounts', activeAccountId, 'orders', order.id), {
                                              status: 'delivered'
                                            });
                                          } catch (err) {
                                            console.error("Error marking as delivered:", err);
                                          }
                                        }}
                                        className="text-[8px] bg-emerald-600 hover:bg-emerald-700 text-white font-black px-1.5 py-0.5 rounded shadow-sm hover:scale-105 transition-all flex items-center gap-1 cursor-pointer"
                                        title={isDeliveryOrTakeoutSession ? "Marcar como Entregado / Despachado" : "Cambiar estado a Servido"}
                                      >
                                        <Check size={9} /> {isDeliveryOrTakeoutSession ? 'Entregado' : 'Servido'}
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </div>
                              <div className="flex flex-col items-end shrink-0 pt-0.5">
                                <span className="font-mono text-xs font-semibold text-slate-900">{formatPrice(itemPrice * (order.quantity || 1))}</span>
                              </div>
                            </div>
                            );
                          })}
                          {activeOrders.length === 0 && (
                            <div className="text-center text-slate-400 text-xs py-4 italic">No hay pedidos registrados</div>
                          )}
                        </div>
                      </div>

                      <div className="bg-white rounded-2xl p-4 shadow-sm border border-slate-100">
                        <div className="flex items-center justify-between mb-3">
                          <span className="font-bold text-xs text-slate-500 uppercase tracking-wider">Subtotal</span>
                          <span className="font-mono text-sm font-bold">{formatPrice(activeOrdersTotal)}</span>
                        </div>
                        
                        {deliveryFeeAmount > 0 && (
                          <div className="flex items-center justify-between mb-3 pb-3 border-b border-slate-100">
                            <span className="font-bold text-xs text-amber-700">
                              Envío / Delivery {selectedSession?.deliveryZoneName ? `(${selectedSession.deliveryZoneName})` : ''}
                            </span>
                            <span className="font-mono text-xs font-bold text-amber-800">{formatPrice(deliveryFeeAmount)}</span>
                          </div>
                        )}

                        {showServiceCharge && (
                          <div className="flex items-center justify-between mb-4 pb-4 border-b border-slate-100">
                            <label className="flex items-center gap-2 cursor-pointer group">
                              <input type="checkbox" className="w-4 h-4 rounded text-black border-slate-200 border-2" checked={includeTip} onChange={e => setIncludeTip(e.target.checked)} />
                              <span className="font-bold text-xs group-hover:text-black text-slate-500 transition-colors">
                                Incluir {servicePercent}% Servicio
                              </span>
                            </label>
                            <span className="font-mono text-xs font-bold text-slate-600">{formatPrice(tipAmount)}</span>
                          </div>
                        )}

                        <div className="flex items-end justify-between">
                          <div>
                            <div className="font-black text-slate-400 text-[10px] uppercase tracking-widest mb-1">Total a Pagar ({activeCurrency})</div>
                            <div className="text-2xl font-black text-slate-950">{formatPrice(finalTotal)}</div>
                          </div>
                          <div className="text-right flex flex-col items-end">
                            <div className="font-black text-slate-400 text-[9px] uppercase tracking-widest mb-1">En Bolívares</div>
                            <div className="text-lg font-black text-slate-800">{formatBs(toBolivares(finalTotal))}</div>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="p-3.5 sm:p-5 bg-white border-t border-slate-200/80 flex flex-col gap-2 shrink-0 z-30 shadow-[0_-10px_30px_rgba(0,0,0,0.08)] pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-4">
                      {selectedTable.id.startsWith('delivery-') ? (
                        <>
                          {activeOrders.length > 0 ? (
                            <>
                              {(() => {
                                const deliverySession = getSessionForTable(selectedTable.id);
                                const isAlreadyValidated = deliverySession?.paymentStatus === 'validated';

                                if (!isAlreadyValidated) {
                                  return (
                                    <div className="space-y-2">
                                      <button
                                        type="button"
                                        onClick={() => deliverySession && openPreBillTicket(deliverySession)}
                                        className="w-full bg-amber-50 hover:bg-amber-100 text-amber-950 border border-amber-300/80 p-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 transition-all cursor-pointer"
                                      >
                                        <Printer size={15} className="text-amber-700" />
                                        <span>Ver / Enviar Pre-Cuenta (Sin Pagar)</span>
                                      </button>
                                      <button 
                                        type="button"
                                        onClick={() => openWaiterPaymentModal(deliverySession)}
                                        className="w-full bg-slate-950 hover:bg-black text-white p-4 rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-all hover:scale-[1.01] shadow-lg shadow-black/10 cursor-pointer"
                                      >
                                        <Receipt size={18} className="text-amber-400" />
                                        <span>Declarar Pago y Cobrar ({formatPrice(finalTotal)})</span>
                                      </button>
                                      {deliverySession && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setWaiterCancelModal({
                                              session: deliverySession,
                                              table: selectedTable,
                                              reason: '',
                                              isSubmitting: false
                                            })
                                          }
                                          className="w-full bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 p-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 transition-all cursor-pointer"
                                        >
                                          <Trash2 size={14} />
                                          <span>Anular Pedido y Devolver Stock</span>
                                        </button>
                                      )}
                                    </div>
                                  );
                                }

                                return (
                                  <button 
                                    type="button"
                                    onClick={async () => {
                                      try {
                                        if (!deliverySession) return;
                                        
                                        // Mark as completed
                                        await updateDoc(doc(db, 'sessions', deliverySession.id), {
                                          status: 'completed',
                                          'payment.totalUSD': finalTotal,
                                          'payment.timestamp': deliverySession.payment?.timestamp || new Date().toISOString()
                                        });

                                        // Mark all orders as delivered
                                        const ordersRef = collection(db, 'sessions', deliverySession.id, 'accounts', 'default', 'orders');
                                        const orderSnaps = await getDocs(ordersRef);
                                        const promises = orderSnaps.docs.map(orderDoc => {
                                          return updateDoc(doc(db, 'sessions', deliverySession.id, 'accounts', 'default', 'orders', orderDoc.id), {
                                            status: 'delivered'
                                          });
                                        });
                                        await Promise.all(promises);

                                        const waiterName = currentUser?.name || localStorage.getItem('demo_user_name') || 'Mesero';
                                        await logAction('order', waiterName, 'Entregó y cerró delivery', `Pedido de ${deliverySession.customerName} - Total: ${formatPrice(finalTotal)} ${activeCurrency}`);

                                        setSelectedTable(null);
                                        alert('✅ Pedido entregado y cerrado con éxito.');
                                      } catch (err) {
                                        console.error('Error closing delivery session:', err);
                                        alert('Error al marcar como entregado.');
                                      }
                                    }}
                                    className="w-full bg-emerald-600 hover:bg-emerald-700 text-white p-4 rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-all hover:scale-[1.01] shadow-lg shadow-emerald-600/10 cursor-pointer"
                                  >
                                    <CheckCircle2 size={18} />
                                    <span>Marcar como Entregado / Despachado</span>
                                  </button>
                                );
                              })()}
                            </>
                          ) : (
                            <button 
                              type="button"
                              onClick={async () => {
                                if (!selectedTable) return;
                                const session = getSessionForTable(selectedTable.id);
                                if (!session) return;
                                
                                await updateDoc(doc(db, 'sessions', session.id), { status: 'cancelled' });
                                
                                const waiterName = currentUser?.name || localStorage.getItem('demo_user_name') || 'Mesero';
                                await logAction('order', waiterName, 'Canceló delivery (sin consumo)', `Pedido de ${session.customerName}`);
                                
                                setSelectedTable(null);
                                setActiveTab('menu');
                              }}
                              className="w-full bg-rose-50 text-rose-600 p-4 rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-all hover:bg-rose-100"
                            >
                              <X size={18} />
                              Cancelar Pedido (Sin consumo)
                            </button>
                          )}
                        </>
                      ) : (
                        activeOrders.length > 0 ? (
                          <>
                            {!activeShift && (
                              <div className="mb-2 p-3 bg-amber-500/10 border border-amber-500/25 rounded-xl flex items-center gap-2 text-xs text-amber-800">
                                <AlertTriangle size={15} className="text-amber-600 shrink-0" />
                                <span><strong>Caja Cerrada:</strong> Facturación bloqueada hasta abrir turno.</span>
                              </div>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                const sess = getSessionForTable(selectedTable.id);
                                if (sess) openPreBillTicket(sess);
                              }}
                              className="w-full bg-amber-50 hover:bg-amber-100 text-amber-950 border border-amber-300/80 p-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 transition-all cursor-pointer"
                            >
                              <Printer size={15} className="text-amber-700" />
                              <span>Ver / Enviar Pre-Cuenta (Sin Pagar)</span>
                            </button>
                            <button 
                              type="button"
                              onClick={() => openWaiterPaymentModal(getSessionForTable(selectedTable.id))}
                              className="w-full bg-black text-white p-4 rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-all hover:scale-[1.02] shadow-lg shadow-black/10 cursor-pointer"
                            >
                              <Receipt size={18} />
                              Cerrar Mesa y Pagar
                            </button>
                            {(() => {
                              const currentTblSession = getSessionForTable(selectedTable.id);
                              if (!currentTblSession) return null;
                              return (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setWaiterCancelModal({
                                      session: currentTblSession,
                                      table: selectedTable,
                                      reason: '',
                                      isSubmitting: false
                                    })
                                  }
                                  className="w-full bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 p-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 transition-all cursor-pointer"
                                >
                                  <Trash2 size={14} />
                                  <span>Anular Comanda / Liberar Mesa</span>
                                </button>
                              );
                            })()}
                          </>
                        ) : (
                          <button 
                            type="button"
                            onClick={async () => {
                              if (!selectedTable) return;
                              const session = getSessionForTable(selectedTable.id);
                              if (!session) return;
                              
                              // Cancelar mesa sin consumo
                              await updateDoc(doc(db, 'sessions', session.id), { status: 'cancelled' });
                              
                              // Close any ghost sessions for this table just in case
                              const ghostSessions = activeSessions.filter(s => s.tableId === session.tableId && s.id !== session.id);
                              for (const ghost of ghostSessions) {
                                await updateDoc(doc(db, 'sessions', ghost.id), { status: 'cancelled' }).catch(console.error);
                              }
                              
                              if (!selectedTable.id.startsWith('delivery-')) {
                                await updateDoc(doc(db, 'tables', selectedTable.id), { status: 'free' });
                              }

                              // Write audit log
                              const waiterName = currentUser?.name || localStorage.getItem('demo_user_name') || 'Mesero';
                              await logAction('order', waiterName, 'Canceló mesa (sin consumo)', formatTableLabel(selectedTable.number));
                              
                              setSelectedTable(null);
                              setActiveTab('menu');
                            }}
                            className="w-full bg-rose-50 text-rose-600 p-4 rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-all hover:bg-rose-100"
                          >
                            <X size={18} />
                            Cancelar Mesa (Sin consumo)
                          </button>
                        )
                      )}

                    </div>
                  </div>
                )}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
      {/* Payment Modal */}
      {/* Creating Delivery Modal */}
      <AnimatePresence>
        {isCreatingDelivery && (
          <div className="fixed inset-0 lg:absolute lg:inset-0 z-[60] bg-[#F8F9FA] flex flex-col overflow-y-auto">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="bg-[#F8F9FA] p-4 sm:p-6 w-full h-full flex flex-col min-h-0 relative max-w-3xl mx-auto"
            >
              {/* Header */}
              <div className="flex items-center gap-3 mb-4 shrink-0 pb-3 border-b border-slate-200">
                <button 
                  onClick={() => {
                    setIsCreatingDelivery(false);
                    setDeliveryName('');
                    setDeliveryPhone('');
                    setDeliveryAddress('');
                    setDeliveryReference('');
                    setDeliveryWhatsappLocation('');
                    setDeliveryPaymentMethod('Efectivo');
                    setDeliveryPaymentReference('');
                    setSelectedDeliveryCrmClient(null);
                    setCrmClientSearch('');
                  }}
                  className="px-3.5 py-2 bg-slate-200/80 hover:bg-slate-300 text-slate-800 rounded-xl transition-colors text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <ArrowLeft size={16} />
                  <span>Atrás</span>
                </button>
                <div>
                  <h3 className="text-lg font-black text-slate-900 leading-tight">Nuevo Pedido Delivery / Para Llevar</h3>
                  <p className="text-xs text-slate-500 font-medium">Asigna el cliente y tipo de entrega para comenzar a cargar la comanda</p>
                </div>
              </div>

              <div className="space-y-4 overflow-y-auto pr-1 scrollbar-thin my-2 flex-1 pb-4">
                {/* 1. Delivery Type Selector */}
                <div className="bg-white p-3.5 rounded-2xl border border-slate-200/90 shadow-2xs space-y-2">
                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500">
                    1. Modalidad de Entrega
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setDeliveryType('delivery')}
                      className={`py-3 px-3 rounded-xl font-black text-xs flex items-center justify-center gap-2 border-2 transition-all cursor-pointer ${
                        deliveryType === 'delivery'
                          ? 'bg-slate-950 text-white border-slate-950 shadow-md'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <span className="text-base">🛵</span>
                      <span>Delivery a Domicilio</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeliveryType('pickup')}
                      className={`py-3 px-3 rounded-xl font-black text-xs flex items-center justify-center gap-2 border-2 transition-all cursor-pointer ${
                        deliveryType === 'pickup'
                          ? 'bg-slate-950 text-white border-slate-950 shadow-md'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <span className="text-base">🛍️</span>
                      <span>Retiro en Local (Pick Up)</span>
                    </button>
                  </div>
                </div>

                {/* 2. Customer Selector / CRM Integration */}
                <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500">
                      2. Datos del Cliente
                    </label>

                    {/* Mode Toggle Pills: CRM vs New */}
                    <div className="flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200/80">
                      <button
                        type="button"
                        onClick={() => setDeliveryClientMode('crm')}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all flex items-center gap-1 cursor-pointer ${
                          deliveryClientMode === 'crm' 
                            ? 'bg-white text-slate-900 shadow-2xs' 
                            : 'text-slate-500 hover:text-slate-900'
                        }`}
                      >
                        <Users size={12} />
                        <span>Buscar en CRM ({clients.length})</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDeliveryClientMode('new');
                          setSelectedDeliveryCrmClient(null);
                        }}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all flex items-center gap-1 cursor-pointer ${
                          deliveryClientMode === 'new' 
                            ? 'bg-white text-slate-900 shadow-2xs' 
                            : 'text-slate-500 hover:text-slate-900'
                        }`}
                      >
                        <UserPlus size={12} />
                        <span>Nuevo Cliente</span>
                      </button>
                    </div>
                  </div>

                  {/* CRM SEARCH MODE */}
                  {deliveryClientMode === 'crm' && (
                    <div className="space-y-3">
                      {selectedDeliveryCrmClient ? (
                        /* Selected CRM Client Card */
                        <div className="p-3.5 bg-emerald-50/80 border border-emerald-200 rounded-2xl flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white font-black text-sm flex items-center justify-center shrink-0 shadow-2xs">
                              {selectedDeliveryCrmClient.name?.charAt(0).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="text-sm font-black text-emerald-950 truncate">
                                  {selectedDeliveryCrmClient.name}
                                </span>
                                <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 border border-emerald-200">
                                  CRM ✓
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 font-medium mt-0.5">
                                {selectedDeliveryCrmClient.phone && (
                                  <span className="flex items-center gap-1 text-slate-700 font-bold">
                                    <Phone size={11} className="text-emerald-600" /> {selectedDeliveryCrmClient.phone}
                                  </span>
                                )}
                                {selectedDeliveryCrmClient.address && (
                                  <span className="flex items-center gap-1 text-slate-500 truncate max-w-[200px]">
                                    <MapPin size={11} className="text-rose-500 shrink-0" /> {selectedDeliveryCrmClient.address}
                                  </span>
                                )}
                                {selectedDeliveryCrmClient.debt > 0 && (
                                  <span className="text-rose-600 font-black">
                                    • Deuda: {formatPrice(selectedDeliveryCrmClient.debt)}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={handleClearSelectedDeliveryClient}
                            className="px-2.5 py-1.5 bg-white hover:bg-slate-100 text-slate-700 rounded-xl text-xs font-bold border border-emerald-200 transition-colors shrink-0 cursor-pointer"
                          >
                            Cambiar
                          </button>
                        </div>
                      ) : (
                        /* Search input and live customer results */
                        <div className="space-y-2">
                          <div className="relative">
                            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={15} />
                            <input
                              type="text"
                              value={crmClientSearch}
                              onChange={e => setCrmClientSearch(e.target.value)}
                              placeholder="Buscar cliente por nombre, teléfono o cédula..."
                              autoFocus
                              className="w-full bg-slate-50 border border-slate-200 focus:border-slate-900 rounded-xl pl-9 pr-8 py-2.5 outline-none font-bold text-xs text-slate-900 transition-all placeholder:text-slate-400 focus:bg-white"
                            />
                            {crmClientSearch && (
                              <button
                                type="button"
                                onClick={() => setCrmClientSearch('')}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-black p-1"
                              >
                                <X size={14} />
                              </button>
                            )}
                          </div>

                          {/* Matching list of CRM clients */}
                          <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                            {filteredCrmClients.map(client => (
                              <button
                                key={client.id}
                                type="button"
                                onClick={() => handleSelectDeliveryClient(client)}
                                className="w-full p-2.5 rounded-xl border border-slate-100 hover:border-slate-300 bg-slate-50/70 hover:bg-slate-100/80 transition-all flex items-center justify-between gap-2 text-left cursor-pointer group"
                              >
                                <div className="min-w-0 flex items-center gap-2.5">
                                  <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 flex items-center justify-center font-black text-xs text-slate-700 shrink-0 group-hover:bg-slate-900 group-hover:text-white transition-colors">
                                    {client.name ? client.name.charAt(0).toUpperCase() : 'C'}
                                  </div>
                                  <div className="min-w-0">
                                    <span className="text-xs font-black text-slate-900 block truncate">
                                      {client.name}
                                    </span>
                                    <div className="flex items-center gap-2 text-[10px] text-slate-500 font-medium">
                                      {client.phone && <span>{client.phone}</span>}
                                      {client.address && <span className="truncate max-w-[160px]">📍 {client.address}</span>}
                                    </div>
                                  </div>
                                </div>
                                <span className="text-[10px] font-black text-indigo-600 bg-indigo-50 group-hover:bg-indigo-600 group-hover:text-white px-2 py-1 rounded-lg transition-colors shrink-0">
                                  Seleccionar +
                                </span>
                              </button>
                            ))}

                            {filteredCrmClients.length === 0 && (
                              <div className="p-4 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200">
                                <p className="text-xs text-slate-500 font-bold mb-1.5">No se encontró cliente con "{crmClientSearch}"</p>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDeliveryName(crmClientSearch.trim());
                                    setDeliveryClientMode('new');
                                  }}
                                  className="text-xs font-black text-indigo-600 hover:underline inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <UserPlus size={13} />
                                  Crear "{crmClientSearch.trim()}" como nuevo cliente
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* MANUAL / NEW CUSTOMER MODE */}
                  {deliveryClientMode === 'new' && (
                    <div className="space-y-3 pt-1">
                      <div>
                        <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                          Nombre del Cliente <span className="text-rose-500">*</span>
                        </label>
                        <input 
                          type="text" 
                          value={deliveryName}
                          onChange={e => setDeliveryName(e.target.value)}
                          placeholder="Ej. María Gómez"
                          autoFocus
                          className="w-full bg-slate-50 border border-slate-200 focus:border-slate-900 rounded-xl p-3 outline-none font-bold text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white transition-all"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                          Teléfono / WhatsApp (Opcional)
                        </label>
                        <input 
                          type="tel" 
                          value={deliveryPhone}
                          onChange={e => setDeliveryPhone(e.target.value)}
                          placeholder="Ej. +58 412 1234567"
                          className="w-full bg-slate-50 border border-slate-200 focus:border-slate-900 rounded-xl p-3 outline-none font-bold text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white transition-all font-mono"
                        />
                      </div>

                      {/* Checkbox to auto-save to CRM */}
                      <label className="flex items-center gap-2.5 p-2.5 bg-slate-50 border border-slate-200 rounded-xl cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={saveNewClientToCrm}
                          onChange={e => setSaveNewClientToCrm(e.target.checked)}
                          className="accent-slate-950 rounded w-4 h-4 cursor-pointer"
                        />
                        <div>
                          <span className="text-xs font-black text-slate-800 block">Guardar este cliente en CRM</span>
                          <span className="text-[10px] text-slate-400 font-medium block">Quedará registrado para historial, pedidos futuros y deudas</span>
                        </div>
                      </label>
                    </div>
                  )}
                </div>

                {/* 3. Delivery Address & Zone (only if type is delivery) */}
                {deliveryType === 'delivery' && (
                  <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs space-y-3">
                    <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500">
                      3. Dirección & Zona de Despacho
                    </label>

                    {/* Zone Selector */}
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 block mb-1.5 uppercase">
                        Zona de Envío (Tarifa Delivery)
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {deliveryZones.map(zone => {
                          const isSelected = selectedZoneId === zone.id;
                          return (
                            <button
                              key={zone.id}
                              type="button"
                              onClick={() => setSelectedZoneId(zone.id)}
                              className={`p-3 rounded-xl border-2 text-left transition-all flex flex-col justify-between cursor-pointer ${
                                isSelected
                                  ? 'bg-slate-950 text-white border-slate-950 shadow-md'
                                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              <span className="text-xs font-black truncate block">{zone.name}</span>
                              <span className={`text-xs font-black font-mono mt-1 ${isSelected ? 'text-amber-400' : 'text-slate-900'}`}>
                                +{formatPrice(zone.priceUSD)} {activeCurrency}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                        Dirección de Entrega
                      </label>
                      <textarea 
                        value={deliveryAddress}
                        onChange={e => setDeliveryAddress(e.target.value)}
                        placeholder="Calle, avenida, edificio, nro de casa o apartamento..."
                        rows={2}
                        className="w-full bg-slate-50 border border-slate-200 focus:border-slate-900 rounded-xl p-2.5 outline-none font-medium text-xs resize-none focus:bg-white"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                          Punto de Referencia (Opcional)
                        </label>
                        <input 
                          type="text" 
                          value={deliveryReference}
                          onChange={e => setDeliveryReference(e.target.value)}
                          placeholder="Ej. Portón negro frente a la panadería"
                          className="w-full bg-slate-50 border border-slate-200 focus:border-slate-900 rounded-xl p-2.5 outline-none font-medium text-xs focus:bg-white"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                          Enlace GPS (Opcional)
                        </label>
                        <div className="relative flex items-center">
                          <Navigation className="absolute left-2.5 text-slate-400 -rotate-45" size={13} />
                          <input 
                            type="text" 
                            value={deliveryWhatsappLocation}
                            onChange={e => setDeliveryWhatsappLocation(e.target.value)}
                            placeholder="Link de Maps o WhatsApp"
                            className="w-full bg-slate-50 border border-slate-200 focus:border-slate-900 rounded-xl pl-8 pr-2.5 py-2.5 outline-none font-medium text-xs focus:bg-white"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* 4. Payment Selection (Logical & Non-blocking) */}
                <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs space-y-3">
                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500">
                    4. Estado de Pago al Abrir Pedido
                  </label>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setDeliveryPaymentChoice('on_delivery')}
                      className={`p-3.5 rounded-xl border-2 text-left transition-all cursor-pointer ${
                        deliveryPaymentChoice === 'on_delivery'
                          ? 'bg-emerald-50 border-emerald-600 text-emerald-950 shadow-2xs'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-base">💵</span>
                        <span className="text-xs font-black">Cobrar al Entregar / En Caja</span>
                      </div>
                      <p className="text-[10px] text-slate-500 font-medium">
                        Cargas la comida primero y el cliente paga al recibir o en caja una vez armada la comanda.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setDeliveryPaymentChoice('preset')}
                      className={`p-3.5 rounded-xl border-2 text-left transition-all cursor-pointer ${
                        deliveryPaymentChoice === 'preset'
                          ? 'bg-slate-900 border-slate-900 text-white shadow-md'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-base">💳</span>
                        <span className="text-xs font-black">Indicar Método Tentativo</span>
                      </div>
                      <p className={`text-[10px] font-medium ${deliveryPaymentChoice === 'preset' ? 'text-slate-300' : 'text-slate-500'}`}>
                        Registrar cómo prevé pagar el cliente. El cobro real se declara al entregar.
                      </p>
                    </button>
                  </div>

                  {deliveryPaymentChoice === 'preset' && (
                    <div className="pt-2 space-y-2 border-t border-slate-100">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                          Método Tentativo que usará el cliente:
                        </label>
                        <select
                          value={deliveryPaymentMethod}
                          onChange={e => setDeliveryPaymentMethod(e.target.value)}
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 outline-none font-bold text-xs"
                        >
                          <option value="Efectivo">💵 Efectivo ($ / Bs)</option>
                          <option value="Pago Móvil">📱 Pago Móvil (Bs)</option>
                          <option value="Zelle">📧 Zelle ($)</option>
                          <option value="Punto de Venta">💳 Punto de Venta (Tarjeta)</option>
                          <option value="Transferencia">🏦 Transferencia Bancaria</option>
                        </select>
                        <p className="text-[10px] text-slate-400 mt-1">
                          💡 No se pide referencia todavía. El pago se declarará y registrará en caja al despachar o entregar el pedido.
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Bottom Sticky Action */}
              <div className="pt-3 border-t border-slate-200 shrink-0 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
                <button 
                  onClick={createDelivery}
                  disabled={!deliveryName.trim() || isSubmittingDelivery}
                  className={`w-full py-4 px-4 rounded-2xl font-black text-sm transition-all flex justify-center items-center gap-2 cursor-pointer shadow-lg active:scale-[0.99] ${
                    deliveryName.trim() && !isSubmittingDelivery
                      ? 'bg-slate-950 text-white hover:bg-black shadow-black/10' 
                      : 'bg-slate-200 text-slate-400 cursor-not-allowed shadow-none'
                  }`}
                >
                  <ShoppingBag size={18} />
                  <span>
                    {isSubmittingDelivery 
                      ? 'Abriendo Pedido...' 
                      : `Crear Pedido de ${deliveryName.trim() || 'Cliente'} y Cargar Comanda →`}
                  </span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Editing Delivery Info Modal */}
      <AnimatePresence>
        {isEditingDeliveryInfo && (
          <div className="fixed inset-0 lg:absolute lg:inset-0 z-[60] bg-[#F8F9FA] flex flex-col overflow-y-auto">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="bg-[#F8F9FA] p-4 sm:p-6 w-full h-full flex flex-col min-h-0 relative"
            >
              <div className="flex items-center gap-3 mb-4 shrink-0 pb-3 border-b border-slate-200">
                <button 
                  onClick={() => setIsEditingDeliveryInfo(null)}
                  className="px-3.5 py-2 bg-slate-200/80 hover:bg-slate-300 text-slate-800 rounded-xl transition-colors text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <ArrowLeft size={16} />
                  <span>Atrás</span>
                </button>
                <div>
                  <h3 className="text-lg font-bold text-slate-900 leading-tight">Editar Datos del Pedido</h3>
                  <p className="text-xs text-slate-500">Actualiza los datos de contacto y envío de este pedido.</p>
                </div>
              </div>

              <div className="space-y-4 overflow-y-auto pr-1 scrollbar-thin my-2 flex-1">
                {/* Delivery Type Selector */}
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-1.5">Tipo de Pedido</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setEditDeliveryType('delivery')}
                      className={`py-2.5 px-3 rounded-2xl font-bold text-xs flex items-center justify-center gap-2 border transition-all cursor-pointer ${
                        editDeliveryType === 'delivery'
                          ? 'bg-black text-white border-black shadow-sm'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <span>🚚 Delivery</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditDeliveryType('pickup')}
                      className={`py-2.5 px-3 rounded-2xl font-bold text-xs flex items-center justify-center gap-2 border transition-all cursor-pointer ${
                        editDeliveryType === 'pickup'
                          ? 'bg-black text-white border-black shadow-sm'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <span>🥡 Para Llevar</span>
                    </button>
                  </div>
                </div>

                {/* Customer Name */}
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-1.5">Nombre del Cliente</label>
                  <input 
                    type="text" 
                    value={editCustomerName}
                    onChange={e => setEditCustomerName(e.target.value)}
                    placeholder="Ej. María Gómez"
                    className="w-full bg-slate-50 border border-slate-100 rounded-2xl p-3 outline-none focus:border-black font-medium text-sm"
                  />
                </div>

                {/* Customer Phone */}
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-1.5">Teléfono / WhatsApp</label>
                  <input 
                    type="tel" 
                    value={editCustomerPhone}
                    onChange={e => setEditCustomerPhone(e.target.value)}
                    placeholder="Ej. +58 412 1234567"
                    className="w-full bg-slate-50 border border-slate-100 rounded-2xl p-3 outline-none focus:border-black font-medium text-sm"
                  />
                </div>

                {/* Delivery Address & Zone (only if type is delivery) */}
                {editDeliveryType === 'delivery' && (
                  <div className="space-y-3 bg-slate-50 p-3 rounded-2xl border border-slate-100">
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-500 mb-1.5">
                        Zona de Envío <span className="text-amber-600 font-bold">(Tarifa de Delivery)</span>
                      </label>
                      <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                        {deliveryZones.map(zone => {
                          const isSelected = editSelectedZoneId === zone.id;
                          return (
                            <button
                              key={zone.id}
                              type="button"
                              onClick={() => setEditSelectedZoneId(zone.id)}
                              className={`w-full p-2.5 rounded-xl border text-left transition-all flex items-center justify-between gap-2 cursor-pointer ${
                                isSelected
                                  ? 'bg-black text-white border-black shadow-sm'
                                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              <div>
                                <span className="text-xs font-bold block">{zone.name}</span>
                                {zone.coveredAreas && (
                                  <span className={`text-[10px] block ${isSelected ? 'text-slate-300' : 'text-slate-400'}`}>
                                    {zone.coveredAreas}
                                  </span>
                                )}
                              </div>
                              <span className={`text-xs font-black shrink-0 ${isSelected ? 'text-amber-300' : 'text-slate-900'}`}>
                                +{formatPrice(zone.priceUSD)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-1.5">Dirección de Entrega</label>
                      <textarea 
                        value={editCustomerAddress}
                        onChange={e => setEditCustomerAddress(e.target.value)}
                        placeholder="Calle, avenida, edificio, nro de casa..."
                        rows={2}
                        className="w-full bg-white border border-slate-200 rounded-2xl p-2.5 outline-none focus:border-black font-medium text-xs resize-none"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-1.5">Punto de Referencia</label>
                      <input 
                        type="text" 
                        value={editDeliveryReference}
                        onChange={e => setEditDeliveryReference(e.target.value)}
                        placeholder="Ej. Frente a la panadería, portón negro..."
                        className="w-full bg-white border border-slate-200 rounded-2xl p-2.5 outline-none focus:border-black font-medium text-xs"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-1.5">Enlace de Ubicación GPS (Opcional)</label>
                      <div className="relative flex items-center">
                        <Navigation className="absolute left-3 text-slate-400 -rotate-45" size={14} />
                        <input 
                          type="text" 
                          value={editWhatsappLocation}
                          onChange={e => setEditWhatsappLocation(e.target.value)}
                          placeholder="Ej. https://maps.google.com/?q=... o link de WhatsApp"
                          className="w-full bg-white border border-slate-200 rounded-2xl pl-8 pr-3 py-2.5 outline-none focus:border-black font-medium text-xs"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* Payment Method Selector */}
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-1.5">Método de Pago</label>
                  <select
                    value={editPaymentMethod}
                    onChange={e => setEditPaymentMethod(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-100 rounded-2xl p-3 outline-none focus:border-black font-medium text-xs"
                  >
                    <option value="Efectivo">Efectivo ($ / Bs)</option>
                    <option value="Pago Móvil">Pago Móvil (Bs)</option>
                    <option value="Zelle">Zelle ($)</option>
                    <option value="Transferencia">Transferencia Bancaria</option>
                    <option value="Punto de Venta">Punto de Venta (Bs)</option>
                  </select>
                </div>

                {/* Payment Reference & Receipt Photo */}
                {editPaymentMethod !== 'Efectivo' && (
                  <div className="space-y-3">
                    {renderPaymentAccountDetails(editPaymentMethod)}

                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-1.5">Referencia de Pago / Banco (Opcional)</label>
                      <input 
                        type="text" 
                        value={editPaymentReference}
                        onChange={e => setEditPaymentReference(e.target.value)}
                        placeholder="Nro de referencia o confirmación"
                        className="w-full bg-slate-50 border border-slate-100 rounded-2xl p-3 outline-none focus:border-black font-medium text-xs font-mono"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between items-center mb-1.5">
                        <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-400">
                          Comprobante / Foto de Pago (Opcional)
                        </label>
                        {editDeliveryReceiptImage && (
                          <button 
                            type="button" 
                            onClick={() => setEditDeliveryReceiptImage(null)} 
                            className="text-[10px] font-bold text-rose-500 hover:underline cursor-pointer"
                          >
                            Eliminar foto
                          </button>
                        )}
                      </div>

                      <label className={`flex flex-col items-center justify-center border-2 border-dashed rounded-2xl p-2.5 cursor-pointer transition-all ${editDeliveryReceiptImage ? 'border-emerald-500 bg-emerald-50/20' : 'border-slate-200 hover:border-black'}`}>
                        <input 
                          type="file" 
                          accept="image/*" 
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            const reader = new FileReader();
                            reader.onloadend = () => {
                              setEditDeliveryReceiptImage(reader.result as string);
                            };
                            reader.readAsDataURL(file);
                          }} 
                          className="hidden" 
                        />
                        {editDeliveryReceiptImage ? (
                          <div className="flex items-center gap-3 w-full">
                            <div className="w-10 h-10 rounded-lg overflow-hidden bg-slate-100 border border-emerald-200 shrink-0">
                              <img src={editDeliveryReceiptImage} alt="Comprobante" className="w-full h-full object-cover" />
                            </div>
                            <div className="text-left">
                              <span className="text-xs font-bold text-emerald-800 block">Comprobante Adjuntado ✓</span>
                            </div>
                          </div>
                        ) : (
                          <div className="text-center py-1">
                            <span className="text-xs font-bold text-slate-600 block">Subir captura / foto del comprobante</span>
                            <span className="text-[10px] text-slate-400 block">Soporta PNG, JPG</span>
                          </div>
                        )}
                      </label>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex gap-2 pt-3 border-t border-slate-100 shrink-0 pb-[max(2rem,calc(env(safe-area-inset-bottom)+1.25rem))] sm:pb-3">
                <button 
                  type="button"
                  onClick={() => setIsEditingDeliveryInfo(null)}
                  className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 py-3 rounded-xl font-bold text-xs transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button 
                  type="button"
                  onClick={async () => {
                    if (!editCustomerName.trim()) return;
                    try {
                      const activeZone = deliveryZones.find(z => z.id === editSelectedZoneId) || deliveryZones[0];
                      const isDeliveryMode = editDeliveryType === 'delivery';
                      const fee = isDeliveryMode ? (activeZone?.priceUSD || 0) : 0;

                      await updateDoc(doc(db, 'sessions', isEditingDeliveryInfo.id), {
                        customerName: editCustomerName.trim(),
                        deliveryType: editDeliveryType,
                        customerPhone: editCustomerPhone.trim(),
                        customerAddress: isDeliveryMode ? editCustomerAddress.trim() : 'Retiro en Local (Pick Up)',
                        deliveryZoneId: isDeliveryMode ? (activeZone?.id || '') : '',
                        deliveryZoneName: isDeliveryMode ? (activeZone?.name || '') : '',
                        deliveryFee: fee,
                        deliveryReference: isDeliveryMode ? editDeliveryReference.trim() : '',
                        whatsappLocation: isDeliveryMode ? editWhatsappLocation.trim() : '',
                        paymentMethod: editPaymentMethod,
                        paymentReference: editPaymentReference.trim(),
                        paymentReceiptImage: editDeliveryReceiptImage,
                        accounts: [{ id: 'default', name: editCustomerName.trim(), status: 'active' }]
                      });
                      
                      setSelectedTable(prev => prev ? { ...prev, number: editCustomerName.trim() } : null);
                      setIsEditingDeliveryInfo(null);
                    } catch (err) {
                      console.error('Error saving delivery details edit:', err);
                    }
                  }}
                  disabled={!editCustomerName.trim()}
                  className={`flex-1 text-white p-4 rounded-xl font-bold transition-all ${editCustomerName.trim() ? 'bg-black hover:bg-slate-800' : 'bg-slate-300 cursor-not-allowed'}`}
                >
                  Guardar Cambios
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isAddingAccount && selectedTable && (
          <div className="fixed inset-0 lg:absolute lg:inset-0 z-[60] bg-[#F8F9FA] flex flex-col items-center justify-center p-6">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="bg-[#F8F9FA] p-6 w-full max-w-md flex flex-col relative"
            >
              <div className="flex items-center gap-3 mb-6 shrink-0 w-full pb-3 border-b border-slate-200">
                <button 
                  onClick={() => {
                    setIsAddingAccount(false);
                    setNewAccountName('');
                  }}
                  className="px-3.5 py-2 bg-slate-200/80 hover:bg-slate-300 text-slate-800 rounded-xl transition-colors text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <ArrowLeft size={16} />
                  <span>Atrás</span>
                </button>
                <div>
                  <h3 className="text-lg font-bold text-slate-900 leading-tight">Nueva Cuenta</h3>
                  <p className="text-xs text-slate-500">
                    {selectedTable.id.startsWith('delivery-') ? `Llevar: ${selectedTable.number}` : formatTableLabel(selectedTable.number)}
                  </p>
                </div>
              </div>

              <div className="space-y-4 mb-8">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-2">Nombre de la persona</label>
                  <input 
                    type="text" 
                    value={newAccountName}
                    onChange={e => setNewAccountName(e.target.value)}
                    placeholder="Ej. Juan Pérez"
                    autoFocus
                    className="w-full bg-white border border-slate-200 rounded-2xl p-4 outline-none focus:border-black font-medium text-sm"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleAddAccount();
                    }}
                  />
                </div>
              </div>

              <button 
                onClick={handleAddAccount}
                disabled={!newAccountName.trim()}
                className={`w-full text-white p-4 rounded-xl font-bold transition-all flex justify-center items-center gap-2 ${newAccountName.trim() ? 'bg-black shadow-lg hover:scale-[1.02]' : 'bg-slate-300 cursor-not-allowed'}`}
              >
                <Plus size={18} /> Crear Cuenta
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isPaying && selectedTable && (
          <div className="absolute inset-0 z-50 bg-[#F8F9FA] flex flex-col overflow-hidden">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="bg-[#F8F9FA] w-full h-full flex flex-col overflow-hidden relative"
            >
              {/* Header */}
              <div className="px-5 py-3.5 border-b border-slate-200/80 bg-white z-20 shrink-0 flex items-center justify-between shadow-2xs">
                <div className="flex items-center gap-3">
                  <button 
                    onClick={() => {
                      setIsPaying(false);
                      setReceiptImage(null);
                      setSelectedClientIdForCredit('');
                      setCreditName('');
                      setCreditPhone('');
                      setCreditId('');
                      setCreditAddress('');
                      setCreditEmail('');
                      setAdminPin('');
                      setAdminPinError('');
                      setNonCreditClientMode('none');
                    }}
                    className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl transition-all text-xs font-bold flex items-center gap-2 cursor-pointer border border-slate-200/70"
                  >
                    <ArrowLeft size={16} />
                    <span>Atrás</span>
                  </button>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base sm:text-lg font-black text-slate-900 tracking-tight leading-tight">Procesar Pago y Confirmación</h3>
                      <span className="text-[10px] font-black uppercase tracking-wider bg-slate-900 text-white px-2 py-0.5 rounded-md">
                        Paso Final
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 font-medium">
                      {selectedTable.id.startsWith('delivery-') ? `Pedido Delivery/Llevar: ${selectedTable.number}` : formatTableLabel(selectedTable.number)} • Verificación de Cobro
                    </p>
                  </div>
                </div>

                {/* Cash Shift Status Badge */}
                {!activeShift ? (
                  <div className="hidden sm:flex items-center gap-2 bg-rose-50 text-rose-700 px-3.5 py-1.5 rounded-xl border border-rose-200 text-xs font-bold">
                    <Lock size={14} className="text-rose-600" />
                    <span>Caja Cerrada</span>
                  </div>
                ) : (
                  <div className="hidden sm:flex items-center gap-2 bg-emerald-50 text-emerald-950 px-3.5 py-1.5 rounded-xl border border-emerald-200 text-xs font-bold">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                    <span>Turno: {activeShift.shiftName}</span>
                  </div>
                )}
              </div>

              {/* Cash Shift Status Warning if closed */}
              {!activeShift && (
                <div className="mx-5 sm:mx-6 mt-4 p-4 bg-amber-500/10 border-2 border-amber-500/30 rounded-2xl flex items-start gap-3 shrink-0">
                  <Lock className="text-amber-600 shrink-0 mt-0.5" size={20} />
                  <div>
                    <h4 className="text-xs font-black uppercase tracking-wider text-amber-950">Apertura de Caja Requerida</h4>
                    <p className="text-xs text-amber-800 mt-1 leading-relaxed">
                      No se puede emitir el cobro porque <strong>no hay ningún turno de caja abierto</strong>. Por normativa fiscal, solicita realizar la <strong>Apertura de Turno</strong> en el módulo de Caja.
                    </p>
                  </div>
                </div>
              )}

              {/* Scrollable Grid Body */}
              <div className="p-4 sm:p-6 overflow-y-auto flex-1 scrollbar-none">
                <div className="max-w-6xl mx-auto grid grid-cols-1 md:grid-cols-12 gap-6">

                  {/* LEFT COLUMN: HERO TOTAL CARD + PAYMENT METHOD SELECTOR */}
                  <div className="md:col-span-5 space-y-5">
                    
                    {/* Total Hero Banner Card */}
                    {(() => {
                      const isIgtfBannerEligible = paymentMethod !== 'mixto' && isIgtfEligibleMethod(paymentMethod, paymentCurrency, selectedPaymentMethodObj);
                      const isCashUsdBanner = isIgtfBannerEligible && settings?.igtfEnabled !== false && includeIgtf;
                      const selCrmBanner = (nonCreditClientMode === 'existing' && selectedClientIdForCredit) ? clients.find(c => c.id === selectedClientIdForCredit) : null;
                      const availAbBanner = Math.max(0, Number(selCrmBanner?.creditBalance || 0));
                      const appAbBanner = (useClientAbono && selCrmBanner && availAbBanner > 0 && paymentMethod !== 'credito' && paymentMethod !== 'mixto')
                        ? Math.min(availAbBanner, finalTotal, Math.max(0, Number(appliedAbonoInput) || 0))
                        : 0;
                      const baseDueBanner = Math.max(0, Number((finalTotal - appAbBanner).toFixed(2)));
                      const igtfUsdBanner = isCashUsdBanner && baseDueBanner > 0.005 ? Number((baseDueBanner * 0.03).toFixed(2)) : 0;
                      const heroTotal = Number((finalTotal + igtfUsdBanner).toFixed(2));
                      return (
                        <div className="bg-slate-900 text-white p-6 rounded-3xl border border-slate-800 shadow-xl relative overflow-hidden">
                          <div className="absolute top-0 right-0 w-48 h-48 bg-emerald-500/10 rounded-full blur-2xl pointer-events-none" />
                          <div className="relative z-10 space-y-4">
                            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                              <span className="text-slate-400 text-[10px] font-black uppercase tracking-widest">Resumen Total de Comanda</span>
                              <span className="text-[10px] font-mono font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 px-2.5 py-0.5 rounded-lg">
                                1 USD = {currentRateBs.toFixed(2)} Bs
                              </span>
                            </div>

                            {isIgtfBannerEligible && settings?.igtfEnabled !== false && (
                              <div className="bg-amber-500/15 border border-amber-400/30 rounded-xl p-2.5 flex items-center justify-between text-xs">
                                <label className="flex items-center gap-2 cursor-pointer font-bold text-amber-200">
                                  <input
                                    type="checkbox"
                                    checked={includeIgtf}
                                    onChange={(e) => setIncludeIgtf(e.target.checked)}
                                    className="w-4 h-4 rounded accent-amber-400"
                                  />
                                  <span>IGTF 3% (Divisas)</span>
                                </label>
                                <span className="font-mono font-black text-amber-300">+{formatPrice(igtfUsdBanner)}</span>
                              </div>
                            )}

                            <div>
                              <span className="text-slate-400 text-[10px] font-black uppercase tracking-widest block mb-0.5">Monto Total ({activeCurrency})</span>
                              <div className="text-3xl sm:text-4xl font-black text-white font-mono tracking-tight">{formatPrice(heroTotal)}</div>
                            </div>

                            <div className="bg-white/10 backdrop-blur-md p-3.5 rounded-2xl border border-white/10 flex items-center justify-between">
                              <div>
                                <span className="text-slate-300 text-[9px] font-black uppercase tracking-wider block">Equivalente Bolívares (VES)</span>
                                <div className="text-xl font-black text-emerald-400 font-mono">{formatBs(toBolivares(heroTotal))}</div>
                              </div>
                              <Receipt size={24} className="text-white/20" />
                            </div>

                            {availablePaymentMethods.some(m => m.id === 'pesos_cop' || m.currency === 'COP' || m.type === 'pesos_cop') && (
                              <div className="bg-amber-500/15 backdrop-blur-md p-3.5 rounded-2xl border border-amber-400/25 flex items-center justify-between">
                                <div>
                                  <span className="text-amber-200 text-[9px] font-black uppercase tracking-wider block">
                                    Equivalente Pesos (COP) • 1 {currencySymbol} = {copRate.toLocaleString('es-CO')} COP
                                  </span>
                                  <div className="text-lg font-black text-amber-300 font-mono">{formatCOP(toCOP(heroTotal))}</div>
                                </div>
                                <span className="text-xl">🇨🇴</span>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })()}

                    {/* Option to pay only specific items / consumption */}
                    {!selectedTable.id.startsWith('delivery-') && (
                      <div className="bg-purple-50/80 border border-purple-200/80 rounded-2xl p-4 flex items-center justify-between gap-3 shadow-2xs">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-xl bg-purple-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                            <Scissors size={18} />
                          </div>
                          <div>
                            <span className="text-xs font-black text-purple-950 block">¿Pago dividido por consumo?</span>
                            <span className="text-[10px] text-purple-700 font-medium block">Cobrar únicamente ítems seleccionados</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setIsPaying(false);
                            initPartialModal();
                          }}
                          className="text-xs bg-purple-900 hover:bg-black text-white font-black px-3 py-2 rounded-xl transition-all shrink-0 shadow-xs flex items-center gap-1 cursor-pointer"
                        >
                          <span>Dividir</span> →
                        </button>
                      </div>
                    )}

                    {/* Coupons Section */}
                    <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-2xs space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                          <Ticket size={15} className="text-indigo-600" />
                          Cupón de Descuento
                        </span>
                        {appliedWaiterCoupon && (
                          <button
                            type="button"
                            onClick={() => {
                              setAppliedWaiterCoupon(null);
                              setWaiterCouponError(null);
                              setWaiterCouponCode('');
                            }}
                            className="text-[10px] font-bold text-rose-600 hover:underline cursor-pointer uppercase"
                          >
                            Quitar
                          </button>
                        )}
                      </div>

                      {appliedWaiterCoupon ? (
                        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="w-6 h-6 rounded-lg bg-emerald-600 text-white flex items-center justify-center font-black text-xs">
                              ✓
                            </span>
                            <div>
                              <span className="font-mono font-black text-xs text-emerald-950 block">
                                {appliedWaiterCoupon.code}
                              </span>
                              <span className="text-[10px] text-emerald-700 font-bold block">
                                {appliedWaiterCoupon.discountType === 'percentage' 
                                  ? `${appliedWaiterCoupon.discountValue}% OFF aplicado` 
                                  : `-$${appliedWaiterCoupon.discountValue} USD aplicado`}
                              </span>
                            </div>
                          </div>
                          <span className="font-black text-xs text-emerald-700">
                            -{formatPrice(waiterCouponDiscount)}
                          </span>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <div className="flex gap-2">
                            <input
                              type="text"
                              placeholder="CÓDIGO (EJ: BISTRO20)"
                              value={waiterCouponCode}
                              onChange={(e) => {
                                setWaiterCouponCode(e.target.value.toUpperCase());
                                setWaiterCouponError(null);
                              }}
                              className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold uppercase outline-none focus:border-slate-900"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const raw = waiterCouponCode.trim().toUpperCase();
                                if (!raw) return;
                                const found = (coupons || []).find(c => c.code.trim().toUpperCase() === raw);
                                if (!found) {
                                  setWaiterCouponError('Cupón no encontrado');
                                  return;
                                }
                                if (found.status !== 'active') {
                                  setWaiterCouponError('Cupón inactivo');
                                  return;
                                }
                                if (found.minSpend && activeOrdersTotal < found.minSpend) {
                                  setWaiterCouponError(`Consumo mín: $${found.minSpend}`);
                                  return;
                                }
                                setAppliedWaiterCoupon(found);
                                setWaiterCouponError(null);
                              }}
                              className="px-4 py-2 bg-slate-900 hover:bg-black text-white text-xs font-bold rounded-xl cursor-pointer"
                            >
                              Aplicar
                            </button>
                          </div>
                          {waiterCouponError && (
                            <p className="text-[10px] font-bold text-rose-600">{waiterCouponError}</p>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Payment Method Selector Grid */}
                    <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-2xs space-y-3">
                      <label className="block text-[11px] font-black uppercase tracking-wider text-slate-800">
                        1. Selecciona Método de Pago
                      </label>
                      <div className="grid grid-cols-2 gap-2.5">
                        {[
                          ...availablePaymentMethods.map(m => ({ id: m.id, label: m.name, currency: m.currency, methodObj: m })),
                          { id: 'mixto', label: 'Pago Mixto', currency: 'any', methodObj: null }
                        ].map(method => {
                          const isSelected = paymentMethod === method.id;
                          return (
                            <button 
                              key={method.id}
                              type="button"
                              onClick={() => {
                                setPaymentMethod(method.id);
                                if (method.methodObj?.currency === 'COP' || method.id === 'pesos_cop' || method.methodObj?.type === 'pesos_cop') {
                                  setPaymentCurrency('COP');
                                  setChangeCurrency('COP');
                                  setChangeMethod('pesos_cop');
                                } else if (method.methodObj?.currency === 'Bs' || method.id === 'efectivo_bs') {
                                  setPaymentCurrency('Bs');
                                  setChangeCurrency('Bs');
                                  setChangeMethod('efectivo_bs');
                                } else if (method.methodObj?.currency === 'EUR') {
                                  setPaymentCurrency('EUR');
                                  setChangeCurrency('USD');
                                  setChangeMethod('efectivo_usd');
                                } else if (method.methodObj?.currency === 'USDT') {
                                  setPaymentCurrency('USDT');
                                  setChangeCurrency('USD');
                                  setChangeMethod('efectivo_usd');
                                } else if (method.id === 'pago_movil' || method.id === 'punto') {
                                  setPaymentCurrency('Bs');
                                } else {
                                  setPaymentCurrency('USD');
                                  setChangeCurrency('USD');
                                  setChangeMethod('efectivo_usd');
                                }
                              }}
                              className={`p-3 rounded-xl border text-left transition-all cursor-pointer relative flex flex-col justify-between h-20 ${
                                isSelected 
                                  ? 'bg-slate-900 border-slate-900 text-white shadow-md ring-2 ring-slate-900/20' 
                                  : 'bg-slate-50/70 border-slate-200/80 text-slate-700 hover:bg-slate-100/80 hover:border-slate-300'
                              }`}
                            >
                              <div className="flex items-center justify-between w-full">
                                <span className={`text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-md ${
                                  isSelected ? 'bg-white/20 text-white' : 'bg-slate-200/80 text-slate-600'
                                }`}>
                                  {method.currency || 'USD'}
                                </span>
                                {isSelected && <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />}
                              </div>
                              <span className="text-xs font-black truncate">{method.label}</span>
                            </button>
                          );
                        })}
                      </div>

                      {paymentMethod !== 'credito' && paymentMethod !== 'mixto' && activeFinanceAccounts.length > 0 && (
                        <div className="pt-2 border-t border-slate-100 space-y-1">
                          <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500">
                            Banco / Caja Receptora (Tesorería)
                          </label>
                          <select
                            value={receivedFinanceAccountId}
                            onChange={(e) => setReceivedFinanceAccountId(e.target.value)}
                            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-slate-900 cursor-pointer"
                          >
                            {candidateReceivingAccounts.map(acc => (
                              <option key={acc.id} value={acc.id}>
                                ✓ {acc.name}{acc.bankOrDetail ? ` (${acc.bankOrDetail})` : ''}
                              </option>
                            ))}
                            {activeFinanceAccounts.some(a => !candidateReceivingAccounts.some(c => c.id === a.id)) && (
                              <optgroup label="Otras cuentas / cajas registradas">
                                {activeFinanceAccounts
                                  .filter(a => !candidateReceivingAccounts.some(c => c.id === a.id))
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

                  {/* RIGHT COLUMN: PAYMENT DETAILS, FILE UPLOADER & CRM IDENTIFICATION */}
                  <div className="md:col-span-7 space-y-5">
                    {(() => {
                      const selectedCrmObj = (nonCreditClientMode === 'existing' && selectedClientIdForCredit)
                        ? clients.find(c => c.id === selectedClientIdForCredit)
                        : null;
                      const availAbono = Math.max(0, Number(selectedCrmObj?.creditBalance || 0));
                      const appliedAbono = (useClientAbono && selectedCrmObj && availAbono > 0 && paymentMethod !== 'credito' && paymentMethod !== 'mixto')
                        ? Math.min(availAbono, finalTotal, Math.max(0, Number(appliedAbonoInput) || 0))
                        : 0;
                      const dueAfterAbono = Math.max(0, Number((finalTotal - appliedAbono).toFixed(2)));
                      const isFullAbono = appliedAbono > 0 && dueAfterAbono <= 0.005;
                      const abonoClientLabel = creditName.trim() || selectedCrmObj?.name || '';
                      const pmBank = selectedPaymentMethodObj?.details?.bank || settings?.pagoMovilBanco || 'Mercantil (0105)';
                      const pmPhone = selectedPaymentMethodObj?.details?.phone || settings?.pagoMovilPhone || '0412-1234567';
                      const pmId = selectedPaymentMethodObj?.details?.accountHolder || settings?.pagoMovilId || 'V-12345678';
                      const zEmail = selectedPaymentMethodObj?.details?.email || settings?.zelleEmail || 'pagos@bistroflow.com';
                      const zHolder = selectedPaymentMethodObj?.details?.accountHolder || settings?.zelleName || 'BistroFlow S.A.';
                      const normMethod = normalizeMethodCode(paymentMethod);
                      const isCopSelected = paymentMethod === 'pesos_cop' || selectedPaymentMethodObj?.currency === 'COP' || selectedPaymentMethodObj?.type === 'pesos_cop';
                      const totalCopDue = Math.round(toCOP(dueAfterAbono));
                      const receivedCopNum = Math.round(Number(cashReceivedCOP) || 0);
                      const changeCop = receivedCopNum - totalCopDue;
                      const changeUsdFromCop = changeCop > 0 ? changeCop / (copRate > 0 ? copRate : 4000) : 0;
                      const targetBs = toBolivares(dueAfterAbono);
                      const recBsNum = Number(cashReceivedBs) || 0;
                      const excessBs = Math.max(0, recBsNum - targetBs);
                      const changeUsdFromBs = excessBs > 0 ? excessBs / (exchangeRate > 0 ? exchangeRate : 1) : 0;
                      const needsVerificationCard = !isFullAbono && ((selectedPaymentMethodObj ? selectedPaymentMethodObj.requiresReference : ['pago_movil', 'zelle', 'punto', 'transferencia'].includes(paymentMethod)) || paymentMethod === 'mixto');

                      return (
                        <>
                          {appliedAbono > 0 && (
                            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-2 text-xs">
                              <div>
                                <span className="font-black text-emerald-950 block">
                                  💰 Saldo a Favor CRM Aplicado: -{formatPrice(appliedAbono)}
                                </span>
                                <span className="text-[11px] font-semibold text-emerald-800">
                                  {isFullAbono
                                    ? 'La cuenta queda cubierta al 100% con el saldo a favor del cliente.'
                                    : `Restante por cobrar con ${selectedPaymentMethodObj?.name || paymentMethod}: ${formatPrice(dueAfterAbono)} (${formatBs(toBolivares(dueAfterAbono))})`}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setUseClientAbono(false);
                                  setAppliedAbonoInput('');
                                }}
                                className="px-2.5 py-1 bg-white border border-emerald-300 text-emerald-800 rounded-lg text-[10px] font-black uppercase cursor-pointer"
                              >
                                Quitar
                              </button>
                            </div>
                          )}

                          {/* Dynamic Info Box Based on Selected Payment Method */}
                          {!isFullAbono && normMethod === 'pago_movil' && (
                            <div className="bg-emerald-50/80 border border-emerald-200 rounded-2xl p-5 space-y-3 shadow-2xs">
                              <div className="flex justify-between items-center pb-2.5 border-b border-emerald-200/70">
                                <div className="flex items-center gap-2">
                                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
                                  <span className="font-black text-xs text-emerald-950 uppercase tracking-wider">Datos {selectedPaymentMethodObj?.name || 'Pago Móvil Oficial'}</span>
                                </div>
                                <button 
                                  type="button"
                                  onClick={() => {
                                    const txt = `PAGO MOVIL ${pmBank}\nTelf: ${pmPhone}\nRIF/CI: ${pmId}\nMonto: Bs. ${(dueAfterAbono * exchangeRate).toFixed(2)}`;
                                    navigator.clipboard.writeText(txt);
                                    alert('¡Datos de Pago Móvil copiados al portapapeles!');
                                  }}
                                  className="text-[10px] font-black text-emerald-800 bg-white border border-emerald-300 hover:bg-emerald-100 px-3 py-1 rounded-lg transition-colors cursor-pointer uppercase shadow-2xs"
                                >
                                  Copiar Datos 📋
                                </button>
                              </div>
                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs text-slate-800 pt-1">
                                <div className="bg-white/80 p-2.5 rounded-xl border border-emerald-100">
                                  <span className="text-[9px] text-slate-400 uppercase font-bold block">Banco</span>
                                  <span className="font-extrabold text-slate-900">{pmBank}</span>
                                </div>
                                <div className="bg-white/80 p-2.5 rounded-xl border border-emerald-100">
                                  <span className="text-[9px] text-slate-400 uppercase font-bold block">Teléfono</span>
                                  <span className="font-extrabold font-mono text-slate-900">{pmPhone}</span>
                                </div>
                                <div className="bg-white/80 p-2.5 rounded-xl border border-emerald-100">
                                  <span className="text-[9px] text-slate-400 uppercase font-bold block">Cédula / RIF</span>
                                  <span className="font-extrabold font-mono text-slate-900">{pmId}</span>
                                </div>
                                <div className="bg-white/80 p-2.5 rounded-xl border border-emerald-100">
                                  <span className="text-[9px] text-slate-400 uppercase font-bold block">Monto a Pagar Bs</span>
                                  <span className="font-black text-emerald-700 font-mono">Bs. {(dueAfterAbono * exchangeRate).toFixed(2)}</span>
                                </div>
                              </div>
                            </div>
                          )}

                          {!isFullAbono && normMethod === 'zelle' && (
                            <div className="bg-indigo-50/80 border border-indigo-200 rounded-2xl p-5 space-y-3 shadow-2xs">
                              <div className="flex justify-between items-center pb-2.5 border-b border-indigo-200/70">
                                <div className="flex items-center gap-2">
                                  <span className="w-2.5 h-2.5 rounded-full bg-indigo-500 animate-pulse" />
                                  <span className="font-black text-xs text-indigo-950 uppercase tracking-wider">Datos de Cuenta {selectedPaymentMethodObj?.name || 'Zelle'}</span>
                                </div>
                                <button 
                                  type="button"
                                  onClick={() => {
                                    const txt = `ZELLE: ${zEmail}\nTitular: ${zHolder}\nMonto: ${formatPrice(dueAfterAbono)} ${activeCurrency}`;
                                    navigator.clipboard.writeText(txt);
                                    alert('¡Datos de Zelle copiados al portapapeles!');
                                  }}
                                  className="text-[10px] font-black text-indigo-800 bg-white border border-indigo-300 hover:bg-indigo-100 px-3 py-1 rounded-lg transition-colors cursor-pointer uppercase shadow-2xs"
                                >
                                  Copiar Datos 📋
                                </button>
                              </div>
                              <div className="grid grid-cols-2 gap-3 text-xs text-slate-800 pt-1">
                                <div className="bg-white/80 p-3 rounded-xl border border-indigo-100 col-span-2">
                                  <span className="text-[9px] text-slate-400 uppercase font-bold block">Correo Zelle</span>
                                  <span className="font-black font-mono text-indigo-900 text-sm break-all">{zEmail}</span>
                                </div>
                                <div className="bg-white/80 p-3 rounded-xl border border-indigo-100">
                                  <span className="text-[9px] text-slate-400 uppercase font-bold block">Titular</span>
                                  <span className="font-extrabold text-slate-900">{zHolder}</span>
                                </div>
                                <div className="bg-white/80 p-3 rounded-xl border border-indigo-100">
                                  <span className="text-[9px] text-slate-400 uppercase font-bold block">Monto ({activeCurrency})</span>
                                  <span className="font-black text-indigo-700 font-mono">{formatPrice(dueAfterAbono)} {activeCurrency}</span>
                                </div>
                              </div>
                            </div>
                          )}

                          {!isFullAbono && !['pago_movil', 'zelle', 'cash', 'efectivo_bs', 'pesos_cop'].includes(normMethod) && paymentMethod !== 'credito' && paymentMethod !== 'mixto' && (selectedPaymentMethodObj?.details?.bank || selectedPaymentMethodObj?.details?.phone || selectedPaymentMethodObj?.details?.email || selectedPaymentMethodObj?.details?.accountHolder || selectedPaymentMethodObj?.details?.notes) && (
                            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 text-xs space-y-1 text-slate-700">
                              <span className="font-black uppercase tracking-wider text-slate-900 block mb-1">Datos de {selectedPaymentMethodObj?.name}</span>
                              {selectedPaymentMethodObj?.details?.bank && <div><strong>Banco / Plataforma:</strong> {selectedPaymentMethodObj.details.bank}</div>}
                              {selectedPaymentMethodObj?.details?.phone && <div><strong>Teléfono / Cuenta:</strong> <span className="font-mono">{selectedPaymentMethodObj.details.phone}</span></div>}
                              {selectedPaymentMethodObj?.details?.email && <div><strong>Correo / Usuario:</strong> <span className="font-mono">{selectedPaymentMethodObj.details.email}</span></div>}
                              {selectedPaymentMethodObj?.details?.accountHolder && <div><strong>Titular:</strong> {selectedPaymentMethodObj.details.accountHolder}</div>}
                              {selectedPaymentMethodObj?.details?.notes && <div className="text-[11px] italic text-slate-500">{selectedPaymentMethodObj.details.notes}</div>}
                            </div>
                          )}

                          {/* Divisa & Cash Calculator Card */}
                          {!isFullAbono && normMethod === 'cash' && (() => {
                            const cashIgtfUSD = (settings?.igtfEnabled !== false && includeIgtf) ? Number((dueAfterAbono * 0.03).toFixed(2)) : 0;
                            return (
                              <DivisaCashCalculator
                                totalUSD={Number((dueAfterAbono + cashIgtfUSD).toFixed(2))}
                                baseTotalUSD={dueAfterAbono}
                                igtfUSD={cashIgtfUSD}
                                currentRateBs={exchangeRate}
                                cashReceivedUSD={cashReceivedUSD}
                                onChangeCashReceivedUSD={setCashReceivedUSD}
                                changeCurrency={changeCurrency}
                                onChangeCurrency={setChangeCurrency}
                                changeMethod={changeMethod}
                                onChangeMethod={setChangeMethod}
                                vueltoPhone={vueltoPhone}
                                onChangeVueltoPhone={setVueltoPhone}
                                vueltoBank={vueltoBank}
                                onChangeVueltoBank={setVueltoBank}
                                vueltoIdNumber={vueltoIdNumber}
                                onChangeVueltoIdNumber={setVueltoIdNumber}
                                vueltoRef={vueltoRef}
                                onChangeVueltoRef={setVueltoRef}
                                isCopEnabled={availablePaymentMethods.some(m => m.id === 'pesos_cop' || m.currency === 'COP' || m.type === 'pesos_cop')}
                                availableMethods={availablePaymentMethods}
                                financeAccounts={activeFinanceAccounts}
                                selectedChangeAccountId={changeFinanceAccountId}
                                onChangeSelectedAccountId={setChangeFinanceAccountId}
                                changePaymentMethodId={changePaymentMethodId}
                                onChangePaymentMethodId={(id, name) => {
                                  setChangePaymentMethodId(id);
                                  setChangePaymentMethodName(name || '');
                                }}
                                showAccountPicker={true}
                                allowAbono={true}
                                abonoClientId={selectedClientIdForCredit}
                                abonoClientName={abonoClientLabel}
                                onRequestSelectAbonoClient={() => setNonCreditClientMode('existing')}
                                businessDefaultBank={settings?.pagoMovilBanco}
                              />
                            );
                          })()}

                          {/* Efectivo Bs Cash Calculator Card */}
                          {!isFullAbono && normMethod === 'efectivo_bs' && (
                            <div className="bg-emerald-50/75 border border-emerald-200 rounded-2xl p-5 space-y-3.5 shadow-2xs">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-black text-xs text-emerald-950 uppercase tracking-wider">
                                  💵 Calculadora de Vuelto (Efectivo Bs.)
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setCashReceivedBs(targetBs.toFixed(2))}
                                  className="px-3 py-1 bg-emerald-700 text-white rounded-lg text-[10px] font-black cursor-pointer"
                                >
                                  Exacto ({formatBs(targetBs)})
                                </button>
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                                <NumericInput
                                  min="0"
                                  step="any"
                                  value={cashReceivedBs}
                                  onChange={e => setCashReceivedBs(e.target.value)}
                                  placeholder={`Ej. ${targetBs.toFixed(2)}`}
                                  className="w-full bg-white border border-emerald-300 rounded-xl px-3.5 py-2.5 text-sm font-mono font-black text-slate-900 outline-none focus:border-emerald-700"
                                />
                                <div className={`px-3.5 py-2.5 rounded-xl border text-xs font-black flex items-center justify-between ${
                                  !cashReceivedBs ? 'bg-white/60 border-emerald-200 text-slate-500' :
                                  recBsNum >= targetBs ? 'bg-emerald-100 border-emerald-300 text-emerald-900' : 'bg-rose-50 border-rose-200 text-rose-700'
                                }`}>
                                  <span>{!cashReceivedBs ? 'Vuelto Bs:' : recBsNum >= targetBs ? 'Vuelto:' : 'Faltan:'}</span>
                                  <span className="font-mono">{cashReceivedBs ? formatBs(Math.abs(recBsNum - targetBs)) : 'Bs. 0,00'}</span>
                                </div>
                              </div>
                              {changeUsdFromBs > 0.005 && (
                                <div className="bg-white border border-emerald-200 rounded-xl p-3.5">
                                  <VueltoDeliverySelector
                                    changeUSD={changeUsdFromBs}
                                    currentRateBs={exchangeRate}
                                    changeCurrency={changeCurrency}
                                    onChangeCurrency={setChangeCurrency}
                                    changeMethod={changeMethod}
                                    onChangeMethod={setChangeMethod}
                                    vueltoPhone={vueltoPhone}
                                    onChangeVueltoPhone={setVueltoPhone}
                                    vueltoBank={vueltoBank}
                                    onChangeVueltoBank={setVueltoBank}
                                    vueltoIdNumber={vueltoIdNumber}
                                    onChangeVueltoIdNumber={setVueltoIdNumber}
                                    vueltoRef={vueltoRef}
                                    onChangeVueltoRef={setVueltoRef}
                                    isCopEnabled={availablePaymentMethods.some(m => m.id === 'pesos_cop' || m.currency === 'COP' || m.type === 'pesos_cop')}
                                    receivedMethodLabel="Bs"
                                    availableMethods={availablePaymentMethods}
                                    financeAccounts={activeFinanceAccounts}
                                    selectedChangeAccountId={changeFinanceAccountId}
                                    onChangeSelectedAccountId={setChangeFinanceAccountId}
                                    changePaymentMethodId={changePaymentMethodId}
                                    onChangePaymentMethodId={(id, name) => {
                                      setChangePaymentMethodId(id);
                                      setChangePaymentMethodName(name || '');
                                    }}
                                    showAccountPicker={true}
                                    allowAbono={true}
                                    abonoClientId={selectedClientIdForCredit}
                                    abonoClientName={abonoClientLabel}
                                    onRequestSelectAbonoClient={() => setNonCreditClientMode('existing')}
                                    businessDefaultBank={settings?.pagoMovilBanco}
                                  />
                                </div>
                              )}
                            </div>
                          )}

                          {/* Pesos Colombianos (COP) Card & Cash Calculator */}
                          {!isFullAbono && isCopSelected && (
                            <div className="bg-amber-50/85 border border-amber-200 rounded-2xl p-5 space-y-4 shadow-2xs">
                              <div className="flex flex-wrap justify-between items-center gap-2 pb-2.5 border-b border-amber-200/70">
                                <div className="flex items-center gap-2">
                                  <span className="text-lg">🇨🇴</span>
                                  <div>
                                    <span className="font-black text-xs text-amber-950 uppercase tracking-wider block">
                                      {selectedPaymentMethodObj?.name || 'Cobro en Pesos Colombianos (COP)'}
                                    </span>
                                    <span className="text-[10px] font-bold text-amber-800">
                                      Tasa manual del local: 1 {currencySymbol} = {copRate.toLocaleString('es-CO')} COP
                                    </span>
                                  </div>
                                </div>
                                <div className="text-right">
                                  <span className="text-[9px] font-black uppercase text-amber-700 block">Total Exacto en COP</span>
                                  <span className="text-lg font-black text-amber-950 font-mono">{formatCOP(totalCopDue)}</span>
                                </div>
                              </div>

                              {(selectedPaymentMethodObj?.details?.bank || selectedPaymentMethodObj?.details?.phone || selectedPaymentMethodObj?.details?.accountHolder || selectedPaymentMethodObj?.details?.notes) && (
                                <div className="bg-white/80 rounded-xl p-3 border border-amber-200/70 text-xs space-y-1 text-slate-700">
                                  {selectedPaymentMethodObj?.details?.bank && <div><strong className="text-slate-900">Banco/Plataforma:</strong> {selectedPaymentMethodObj.details.bank}</div>}
                                  {selectedPaymentMethodObj?.details?.phone && <div><strong className="text-slate-900">Cuenta/Teléfono:</strong> <span className="font-mono">{selectedPaymentMethodObj.details.phone}</span></div>}
                                  {selectedPaymentMethodObj?.details?.accountHolder && <div><strong className="text-slate-900">Titular:</strong> {selectedPaymentMethodObj.details.accountHolder}</div>}
                                  {selectedPaymentMethodObj?.details?.notes && <div className="text-[11px] italic text-slate-600">{selectedPaymentMethodObj.details.notes}</div>}
                                </div>
                              )}

                              {!selectedPaymentMethodObj?.requiresReference && (
                                <div className="space-y-3">
                                  <label className="block text-[10px] font-black uppercase tracking-wider text-amber-900">
                                    Efectivo COP Recibido (Calculadora de Vuelto)
                                  </label>
                                  <div className="flex flex-wrap gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => setCashReceivedCOP(String(totalCopDue))}
                                      className="px-2.5 py-1.5 rounded-lg bg-amber-600 text-white text-[10px] font-black cursor-pointer"
                                    >
                                      Exacto
                                    </button>
                                    {[10000, 20000, 50000, 100000].map(bill => (
                                      <button
                                        key={bill}
                                        type="button"
                                        onClick={() => setCashReceivedCOP(prev => String((Number(String(prev).replace(/[^0-9]/g, '')) || 0) + bill))}
                                        className="px-2.5 py-1.5 rounded-lg bg-white border border-amber-300 hover:bg-amber-100 text-amber-950 text-[10px] font-black cursor-pointer"
                                      >
                                        +${(bill / 1000).toFixed(0)}k
                                      </button>
                                    ))}
                                    {cashReceivedCOP && (
                                      <button
                                        type="button"
                                        onClick={() => setCashReceivedCOP('')}
                                        className="px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-600 text-[10px] font-bold cursor-pointer"
                                      >
                                        Limpiar
                                      </button>
                                    )}
                                  </div>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                                    <NumericInput
                                      allowDecimal={false}
                                      min="0"
                                      step="100"
                                      value={cashReceivedCOP}
                                      onChange={(e) => setCashReceivedCOP(e.target.value)}
                                      placeholder={`Ej. ${totalCopDue}`}
                                      className="w-full bg-white border border-amber-300 rounded-xl px-3.5 py-2.5 text-sm font-mono font-black text-slate-900 outline-none focus:border-amber-700"
                                    />
                                    <div className={`px-3.5 py-2.5 rounded-xl border text-xs font-black flex items-center justify-between ${
                                      !cashReceivedCOP ? 'bg-white/60 border-amber-200 text-slate-500' :
                                      changeCop >= 0 ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-700'
                                    }`}>
                                      <span>{!cashReceivedCOP ? 'Vuelto COP:' : changeCop >= 0 ? 'Vuelto a devolver:' : 'Faltan:'}</span>
                                      <span className="font-mono">{cashReceivedCOP ? formatCOP(Math.abs(changeCop)) : '$0 COP'}</span>
                                    </div>
                                  </div>

                                  {changeUsdFromCop > 0.005 && (
                                    <div className="bg-white border border-amber-200 rounded-xl p-3.5 space-y-2.5">
                                      <VueltoDeliverySelector
                                        changeUSD={changeUsdFromCop}
                                        currentRateBs={exchangeRate}
                                        changeCurrency={changeCurrency}
                                        onChangeCurrency={setChangeCurrency}
                                        changeMethod={changeMethod}
                                        onChangeMethod={setChangeMethod}
                                        vueltoPhone={vueltoPhone}
                                        onChangeVueltoPhone={setVueltoPhone}
                                        vueltoBank={vueltoBank}
                                        onChangeVueltoBank={setVueltoBank}
                                        vueltoIdNumber={vueltoIdNumber}
                                        onChangeVueltoIdNumber={setVueltoIdNumber}
                                        vueltoRef={vueltoRef}
                                        onChangeVueltoRef={setVueltoRef}
                                        isCopEnabled={true}
                                        receivedMethodLabel="COP"
                                        availableMethods={availablePaymentMethods}
                                        financeAccounts={activeFinanceAccounts}
                                        selectedChangeAccountId={changeFinanceAccountId}
                                        onChangeSelectedAccountId={setChangeFinanceAccountId}
                                        changePaymentMethodId={changePaymentMethodId}
                                        onChangePaymentMethodId={(id, name) => {
                                          setChangePaymentMethodId(id);
                                          setChangePaymentMethodName(name || '');
                                        }}
                                        showAccountPicker={true}
                                        allowAbono={true}
                                        abonoClientId={selectedClientIdForCredit}
                                        abonoClientName={abonoClientLabel}
                                        onRequestSelectAbonoClient={() => setNonCreditClientMode('existing')}
                                        businessDefaultBank={settings?.pagoMovilBanco}
                                      />
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          )}

                          {/* Reference & File Receipt Uploader Card */}
                          {needsVerificationCard && paymentMethod !== 'credito' && (
                            <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-2xs space-y-4">
                              <label className="block text-[11px] font-black uppercase tracking-wider text-slate-800">
                                2. Verificación de Transacción
                              </label>

                              {paymentMethod !== 'mixto' && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                  <div>
                                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">Moneda Recibida</label>
                                    <select 
                                      value={paymentCurrency}
                                      onChange={(e) => setPaymentCurrency(e.target.value)}
                                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 outline-none focus:border-slate-900 font-bold text-xs"
                                    >
                                      <option value="Bs">Bolívares (Bs)</option>
                                      <option value="USD">Dólares ($)</option>
                                      <option value="COP">Pesos Colombianos (COP)</option>
                                    </select>
                                  </div>

                                  <div>
                                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                                      Nº de Referencia <span className="text-rose-500 font-extrabold">*</span>
                                    </label>
                                    <input 
                                      type="text" 
                                      value={paymentRef}
                                      onChange={e => setPaymentRef(e.target.value)}
                                      placeholder="Ej. 849201"
                                      required
                                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 outline-none focus:border-slate-900 font-mono font-bold text-xs"
                                    />
                                  </div>
                                </div>
                              )}

                              <div>
                                <div className="flex justify-between items-center mb-1.5">
                                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                    Comprobante / Captura de Pago <span className="text-rose-500 font-extrabold">*</span>
                                  </label>
                                  {receiptImage && (
                                    <button 
                                      type="button" 
                                      onClick={() => setReceiptImage(null)} 
                                      className="text-[10px] font-bold text-rose-600 hover:underline cursor-pointer"
                                    >
                                      Quitar Captura
                                    </button>
                                  )}
                                </div>

                                <label className={`w-full flex items-center justify-center border-2 border-dashed rounded-2xl p-4 cursor-pointer transition-all ${
                                  receiptImage 
                                    ? 'border-emerald-500 bg-emerald-50/30' 
                                    : 'border-slate-200 bg-slate-50/50 hover:bg-slate-100/70 hover:border-slate-400'
                                }`}>
                                  <input 
                                    type="file" 
                                    accept="image/*" 
                                    onChange={handleImageChange} 
                                    className="hidden" 
                                  />
                                  {isUploadingReceipt ? (
                                    <span className="text-xs text-slate-400 animate-pulse font-bold">Procesando imagen...</span>
                                  ) : receiptImage ? (
                                    <div className="flex items-center gap-3">
                                      <div className="w-12 h-12 rounded-xl overflow-hidden bg-slate-100 border border-emerald-300 shrink-0 shadow-2xs">
                                        <img src={receiptImage} alt="Voucher Preview" className="w-full h-full object-cover" />
                                      </div>
                                      <div className="text-left">
                                        <span className="text-xs font-black text-emerald-950 block">✓ Comprobante Adjuntado Correctamente</span>
                                        <span className="text-[10px] text-emerald-700 font-medium block">Haz clic si deseas cambiar la foto</span>
                                      </div>
                                    </div>
                                  ) : (
                                    <div className="text-center py-1">
                                      <span className="text-xs font-black text-slate-700 block">📁 Adjuntar Foto de Comprobante / Voucher</span>
                                      <span className="text-[10px] text-slate-400 font-medium block mt-0.5">Soporta PNG, JPG (OBLIGATORIO)</span>
                                    </div>
                                  )}
                                </label>
                              </div>
                            </div>
                          )}

                          {/* CRM / Customer Identification & Saldo a Favor Card */}
                          {paymentMethod !== 'credito' && (
                            <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-2xs space-y-4">
                              <div className="pb-2 border-b border-slate-100 flex items-center justify-between">
                                <span className="font-black text-xs text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                                  👤 Control de Cliente (CRM)
                                </span>
                                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">(Requerido para Abonos)</span>
                              </div>

                              <div className="grid grid-cols-3 gap-2">
                                {[
                                  { id: 'none', label: 'Sin Registro' },
                                  { id: 'existing', label: 'Elegir CRM' },
                                  { id: 'new', label: 'Nuevo Cliente' }
                                ].map(mode => (
                                  <button
                                    key={mode.id}
                                    type="button"
                                    onClick={() => {
                                      setNonCreditClientMode(mode.id as any);
                                      setSelectedClientIdForCredit('');
                                      setCreditName('');
                                      setCreditPhone('');
                                      setCreditId('');
                                      setCreditAddress('');
                                      setCreditEmail('');
                                      setUseClientAbono(false);
                                      setAppliedAbonoInput('');
                                    }}
                                    className={`py-2 px-2 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all border cursor-pointer ${
                                      nonCreditClientMode === mode.id
                                        ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                                    }`}
                                  >
                                    {mode.label}
                                  </button>
                                ))}
                              </div>

                              {nonCreditClientMode === 'existing' && (
                                <div className="space-y-3 pt-1">
                                  <select
                                    value={selectedClientIdForCredit}
                                    onChange={e => {
                                      const cid = e.target.value;
                                      setSelectedClientIdForCredit(cid);
                                      setUseClientAbono(false);
                                      setAppliedAbonoInput('');
                                      if (cid === '') {
                                        setCreditName('');
                                        setCreditPhone('');
                                        setCreditId('');
                                        setCreditAddress('');
                                        setCreditEmail('');
                                      } else {
                                        const found = clients.find(c => c.id === cid);
                                        if (found) {
                                          setCreditName(found.name || '');
                                          setCreditPhone(found.phone || '');
                                          setCreditId(found.cedula || '');
                                          setCreditAddress(found.address || '');
                                          setCreditEmail(found.correo || '');
                                        }
                                      }
                                    }}
                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 outline-none focus:border-slate-900 font-bold text-xs cursor-pointer text-slate-800"
                                  >
                                    <option value="">-- Seleccionar Cliente del CRM --</option>
                                    {clients.map(c => (
                                      <option key={c.id} value={c.id}>
                                        👤 {c.name} {c.cedula ? `(CI: ${c.cedula})` : ''}
                                        {(c.creditBalance || 0) > 0 ? ` · Saldo a Favor: ${formatPrice(c.creditBalance)}` : ''}
                                      </option>
                                    ))}
                                  </select>

                                  {selectedCrmObj && availAbono > 0 && paymentMethod !== 'mixto' && (
                                    <div className="bg-emerald-50/80 border border-emerald-200 rounded-xl p-3 space-y-2.5">
                                      <div className="flex items-center justify-between gap-2">
                                        <div>
                                          <span className="text-[11px] font-black text-emerald-950 block">
                                            💰 Saldo a Favor Disponible: {formatPrice(availAbono)}
                                          </span>
                                          <span className="text-[10px] text-emerald-800 font-semibold">
                                            Puedes aplicar este saldo abonado para pagar total o parcialmente esta cuenta.
                                          </span>
                                        </div>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const next = !useClientAbono;
                                            setUseClientAbono(next);
                                            if (next) {
                                              setAppliedAbonoInput(Math.min(availAbono, finalTotal).toFixed(2));
                                            } else {
                                              setAppliedAbonoInput('');
                                            }
                                          }}
                                          className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase cursor-pointer shrink-0 border ${
                                            useClientAbono
                                              ? 'bg-emerald-700 text-white border-emerald-700'
                                              : 'bg-white text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                                          }`}
                                        >
                                          {useClientAbono ? '✓ Aplicando' : 'Aplicar Saldo'}
                                        </button>
                                      </div>

                                      {useClientAbono && (
                                        <div className="grid grid-cols-2 gap-2 pt-2 border-t border-emerald-200/80 items-center">
                                          <div>
                                            <label className="text-[9px] font-black uppercase text-emerald-900 block mb-0.5">
                                              Monto a descontar ({currencySymbol})
                                            </label>
                                            <NumericInput
                                              min="0"
                                              max={Math.min(availAbono, finalTotal)}
                                              step="0.01"
                                              value={appliedAbonoInput}
                                              onChange={(e) => setAppliedAbonoInput(e.target.value)}
                                              className="w-full bg-white border border-emerald-300 rounded-lg px-2.5 py-1.5 text-xs font-mono font-black text-slate-900 outline-none"
                                            />
                                          </div>
                                          <div className="text-right">
                                            <span className="text-[9px] font-black uppercase text-emerald-800 block">Restante a Cobrar</span>
                                            <span className="text-sm font-black font-mono text-slate-900">{formatPrice(dueAfterAbono)}</span>
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              )}

                              {nonCreditClientMode === 'new' && (
                                <div className="space-y-3 pt-1 text-xs">
                                  <div>
                                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">Nombre Completo *</label>
                                    <input 
                                      type="text" 
                                      value={creditName}
                                      onChange={e => setCreditName(e.target.value)}
                                      placeholder="Ej. Juan Pérez"
                                      required
                                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 outline-none focus:border-slate-900 font-bold"
                                    />
                                  </div>
                                  <div className="grid grid-cols-2 gap-2">
                                    <div>
                                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">Teléfono *</label>
                                      <input 
                                        type="tel" 
                                        value={creditPhone}
                                        onChange={e => setCreditPhone(e.target.value)}
                                        placeholder="Ej. +584125556677"
                                        required
                                        className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 outline-none focus:border-slate-900 font-bold"
                                      />
                                    </div>
                                    <div>
                                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">Cédula / RIF *</label>
                                      <input 
                                        type="text" 
                                        value={creditId}
                                        onChange={e => setCreditId(e.target.value)}
                                        placeholder="Ej. V-12345678"
                                        required
                                        className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 outline-none focus:border-slate-900 font-bold"
                                      />
                                    </div>
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                          {/* Credit / CxC Client Form when Crédito is selected */}
                          {paymentMethod === 'credito' && (
                            <div className="bg-white border-2 border-amber-300 rounded-2xl p-5 shadow-2xs space-y-4">
                              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-950 space-y-1">
                                <span className="font-black uppercase tracking-wider block">
                                  📋 Venta a Crédito / Cuenta por Cobrar (CxC)
                                </span>
                                <p className="text-[11px] font-medium text-amber-900">
                                  Se cargará <strong>{formatPrice(finalTotal)}</strong> a la deuda del cliente en <strong>Por Cobrar (CxC)</strong> y CRM.
                                </p>
                              </div>

                              <div className="space-y-3">
                                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500">
                                  Seleccionar Cliente Existente (CRM)
                                </label>
                                <select
                                  value={selectedClientIdForCredit}
                                  onChange={e => {
                                    const cid = e.target.value;
                                    setSelectedClientIdForCredit(cid);
                                    if (!cid) {
                                      setCreditName('');
                                      setCreditPhone('');
                                      setCreditId('');
                                      setCreditAddress('');
                                      setCreditEmail('');
                                    } else {
                                      const found = clients.find(c => c.id === cid);
                                      if (found) {
                                        setCreditName(found.name || found.nombre || '');
                                        setCreditPhone(found.phone || '');
                                        setCreditId(found.cedula || '');
                                        setCreditAddress(found.address || '');
                                        setCreditEmail(found.correo || '');
                                      }
                                    }
                                  }}
                                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 outline-none focus:border-slate-900 font-bold text-xs cursor-pointer text-slate-800"
                                >
                                  <option value="">-- Nuevo cliente o seleccionar del CRM --</option>
                                  {clients.map(c => (
                                    <option key={c.id} value={c.id}>
                                      👤 {c.name || c.nombre} {c.cedula ? `(CI: ${c.cedula})` : ''} {c.debt > 0 ? `· Deuda: ${formatPrice(c.debt)}` : ''}
                                    </option>
                                  ))}
                                </select>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                                  <div>
                                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">Nombre Completo *</label>
                                    <input
                                      type="text"
                                      value={creditName}
                                      onChange={e => setCreditName(e.target.value)}
                                      placeholder="Ej. María González"
                                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 outline-none focus:border-slate-900 font-bold"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">Teléfono *</label>
                                    <input
                                      type="tel"
                                      value={creditPhone}
                                      onChange={e => setCreditPhone(e.target.value)}
                                      placeholder="Ej. +584141234567"
                                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 outline-none focus:border-slate-900 font-bold"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">Cédula / RIF *</label>
                                    <input
                                      type="text"
                                      value={creditId}
                                      onChange={e => setCreditId(e.target.value)}
                                      placeholder="Ej. V-12345678"
                                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 outline-none focus:border-slate-900 font-bold"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">Dirección</label>
                                    <input
                                      type="text"
                                      value={creditAddress}
                                      onChange={e => setCreditAddress(e.target.value)}
                                      placeholder="Dirección (opcional)"
                                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 outline-none focus:border-slate-900 font-medium"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">Correo Electrónico</label>
                                    <input
                                      type="email"
                                      value={creditEmail}
                                      onChange={e => setCreditEmail(e.target.value)}
                                      placeholder="cliente@correo.com (opcional)"
                                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 outline-none focus:border-slate-900 font-medium"
                                    />
                                  </div>
                                  {currentUser?.role !== 'admin' && (
                                    <div>
                                      <label className="block text-[10px] font-bold uppercase tracking-wider text-amber-800 mb-1">
                                        PIN Admin (Aprobación Inmediata, opcional)
                                      </label>
                                      <input
                                        type="password"
                                        value={adminPin}
                                        onChange={e => {
                                          setAdminPin(e.target.value);
                                          setAdminPinError('');
                                        }}
                                        placeholder="Dejar vacío para solicitar"
                                        className="w-full bg-amber-50/70 border border-amber-300 rounded-xl p-2.5 outline-none focus:border-slate-900 font-mono font-bold"
                                      />
                                      {adminPinError && <span className="text-[10px] text-rose-600 font-bold block mt-1">{adminPinError}</span>}
                                    </div>
                                  )}
                                </div>
                              </div>
                            </div>
                          )}
                        </>
                      );
                    })()}

                  </div>

                </div>
              </div>

              {/* STICKY BOTTOM ACTION FOOTER BAR */}
              <div className="p-4 sm:p-5 border-t border-slate-200/80 bg-white shrink-0 z-30 shadow-[0_-10px_30px_rgba(0,0,0,0.08)]">
                <button 
                  onClick={handlePayment}
                  disabled={isUploadingReceipt || isSubmittingPayment || !activeShift}
                  className={`w-full py-4 px-6 rounded-2xl font-black text-sm sm:text-base shadow-lg flex justify-center items-center gap-2.5 transition-all cursor-pointer active:scale-[0.99] ${
                    !activeShift
                      ? 'bg-slate-200 text-slate-500 cursor-not-allowed shadow-none'
                      : 'bg-slate-900 hover:bg-black text-white shadow-slate-900/20'
                  }`}
                >
                  {isSubmittingPayment ? (
                    <>
                      <span className="animate-spin">⏳</span>
                      Procesando Pago...
                    </>
                  ) : !activeShift ? (
                    <>
                      <Lock size={18} />
                      Caja Cerrada (Apertura Requerida para Facturar)
                    </>
                  ) : (
                    <>
                      <CheckCircle2 size={20} className="text-emerald-400" />
                      {paymentMethod === 'credito' && currentUser?.role !== 'admin' && !adminPin.trim()
                        ? `Solicitar Crédito (${formatPrice(finalTotal)})`
                        : `Confirmar Pago (${formatPrice(finalTotal)})`}
                    </>
                  )}
                </button>
              </div>

            </motion.div>
          </div>
        )}

      </AnimatePresence>

      {/* WAITER: ITEM DETAIL/CUSTOMIZATION PANEL */}
      <AnimatePresence>
        {selectedItem && (
          <div className="absolute inset-0 z-50 bg-[#F8F9FA] flex flex-col overflow-hidden">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="bg-[#F8F9FA] w-full h-full relative overflow-hidden z-10 flex flex-col"
            >
              {/* Sticky Header Bar */}
              <div className="px-5 py-3.5 border-b border-slate-200/80 bg-white z-20 shrink-0 flex items-center justify-between shadow-2xs">
                <div className="flex items-center gap-3">
                  <button 
                    onClick={() => setSelectedItem(null)}
                    className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl transition-all text-xs font-bold flex items-center gap-2 cursor-pointer border border-slate-200/70"
                  >
                    <ArrowLeft size={16} />
                    <span>Atrás</span>
                  </button>
                  <div>
                    <h3 className="text-base font-black text-slate-900 tracking-tight">{selectedItem.name}</h3>
                    <span className="text-[10px] font-black uppercase tracking-wider text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-md">
                      {selectedItem.category}
                    </span>
                  </div>
                </div>

                {(() => {
                  const customExtrasSum = (selectedItem.customGroups || []).reduce((acc, g) => {
                    const picked = selectedCustomChoices[g.id] || [];
                    return acc + picked.reduce((s, optId) => s + Number(g.options.find(o => o.id === optId)?.price || 0), 0);
                  }, 0);
                  const extrasSum = (selectedExtras || []).reduce((sum, ex) => sum + Number(ex.price || 0), 0);
                  const currentUnitPrice = (selectedVariant ? selectedVariant.price : selectedItem.price) + customExtrasSum + extrasSum;
                  return (
                    <div className="text-right">
                      <span className="text-lg font-black text-slate-950 font-mono">{formatPrice(currentUnitPrice)}</span>
                      <span className="text-xs text-slate-400 font-bold block">{formatBs(toBolivares(currentUnitPrice))}</span>
                    </div>
                  );
                })()}
              </div>

              {/* Scrollable Body - Grid Layout */}
              <div className="p-4 sm:p-6 overflow-y-auto flex-1 scrollbar-none">
                <div className="max-w-5xl mx-auto grid grid-cols-1 md:grid-cols-12 gap-6">

                  {/* LEFT COLUMN: HERO FOOD MEDIA + PRICE + QUICK NOTES */}
                  <div className="md:col-span-5 space-y-5">
                    
                    {/* Media Card */}
                    <div className="bg-white rounded-3xl border border-slate-200/80 overflow-hidden shadow-sm relative group">
                      <div className="h-56 sm:h-64 w-full bg-slate-100 relative overflow-hidden">
                        <img src={resolveMenuItemImage(selectedItem)} alt={selectedItem.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
                        <div className="absolute bottom-4 left-4 right-4 text-white">
                          <span className="text-[10px] font-black uppercase tracking-widest bg-white/20 backdrop-blur-md px-2.5 py-1 rounded-full text-white border border-white/20">
                            {selectedItem.category}
                          </span>
                          <h2 className="text-xl font-black mt-1 text-white drop-shadow-sm">{selectedItem.name}</h2>
                        </div>
                      </div>

                      {(() => {
                        const customExtrasSum = (selectedItem.customGroups || []).reduce((acc, g) => {
                          const picked = selectedCustomChoices[g.id] || [];
                          return acc + picked.reduce((s, optId) => s + Number(g.options.find(o => o.id === optId)?.price || 0), 0);
                        }, 0);
                        const currentUnitPrice = (selectedVariant ? selectedVariant.price : selectedItem.price) + customExtrasSum;
                        return (
                          <div className="p-4 bg-white flex items-center justify-between">
                            <div>
                              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
                                {selectedVariant ? `Precio (${selectedVariant.name})` : 'Precio Unitario'}
                              </span>
                              <span className="text-xl font-black text-slate-950 font-mono">
                                {formatPrice(currentUnitPrice)}
                              </span>
                            </div>
                            <div className="text-right">
                              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">En Bolívares</span>
                              <span className="text-sm font-black text-emerald-700 font-mono">
                                {formatBs(toBolivares(currentUnitPrice))}
                              </span>
                            </div>
                          </div>
                        );
                      })()}
                    </div>

                    {/* Quick Preferences & Custom Instructions */}
                    <div className="bg-white rounded-3xl border border-slate-200/80 p-5 shadow-2xs space-y-3">
                      <label className="block text-[11px] font-black uppercase tracking-wider text-slate-800">
                        Preferencias y Notas Rápidas
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {['Término Medio', 'Bien Cocido', 'Sin Sal', 'Salsa Aparte', 'Poco Picante', 'Bien Tostado'].map(preset => {
                          const isSelected = extraNote.includes(preset);
                          return (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => {
                                if (isSelected) {
                                  setExtraNote(prev => prev.replace(preset, '').replace(/^,\s*|,\s*$/, '').replace(/\s*,\s*,*/g, ', ').trim());
                                } else {
                                  setExtraNote(prev => prev.trim() ? `${prev.trim()}, ${preset}` : preset);
                                }
                              }}
                              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all border cursor-pointer ${
                                isSelected 
                                  ? 'bg-slate-900 text-white border-slate-900 shadow-2xs' 
                                  : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                              }`}
                            >
                              {preset}
                            </button>
                          );
                        })}
                      </div>

                      <div>
                        <textarea
                          value={extraNote}
                          onChange={(e) => setExtraNote(e.target.value)}
                          placeholder="Instrucción especial para la cocina..."
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs font-medium outline-none focus:border-slate-900 resize-none h-16 transition-colors"
                        />
                      </div>
                    </div>

                  </div>

                  {/* RIGHT COLUMN: INGREDIENT CUSTOMIZATION + EXTRAS + KDS TIMING */}
                  <div className="md:col-span-7 space-y-5">

                    {/* SELECCIÓN DE VARIANTE (TAMAÑO / PROTEÍNA) */}
                    {selectedItem.variants && selectedItem.variants.length > 0 && (
                      <div className="bg-gradient-to-br from-indigo-50/90 to-purple-50/50 rounded-3xl border-2 border-indigo-200/80 p-5 shadow-2xs space-y-3">
                        <div className="flex items-center justify-between pb-2 border-b border-indigo-100">
                          <span className="font-black text-xs text-indigo-950 uppercase tracking-wider flex items-center gap-1.5">
                            📏 Tamaño / Opción del Platillo
                          </span>
                          <span className="text-[10px] text-indigo-700 font-extrabold bg-indigo-100/90 px-2 py-0.5 rounded-full">
                            {selectedItem.variants.length} Opciones
                          </span>
                        </div>

                        <p className="text-[11px] text-slate-600 font-medium">
                          Selecciona el tamaño o tipo deseado para actualizar el precio y descontar el inventario exacto:
                        </p>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {selectedItem.variants.map((v) => {
                            const isSelected = selectedVariant?.id === v.id;
                            const variantStock = getVariantStockAlert(selectedItem, v, ingredients);
                            const variantOut = variantStock.status === 'out_of_stock';
                            return (
                              <button
                                key={v.id}
                                type="button"
                                disabled={variantOut}
                                onClick={() => {
                                  setSelectedVariant(v);
                                  setExcludedIds([]);
                                }}
                                className={`flex items-center justify-between p-3.5 rounded-2xl border-2 text-left transition-all ${
                                  variantOut
                                    ? 'bg-slate-100 border-slate-200 text-slate-400 opacity-60 cursor-not-allowed'
                                    : isSelected
                                      ? 'bg-indigo-600 border-indigo-600 text-white shadow-md shadow-indigo-600/25 scale-[1.01] cursor-pointer'
                                      : 'bg-white border-indigo-100 text-slate-800 hover:border-indigo-300 hover:bg-indigo-50/30 cursor-pointer'
                                }`}
                              >
                                <div className="flex items-center gap-2.5 min-w-0 pr-2">
                                  <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                                    isSelected ? 'border-white bg-white text-indigo-600' : 'border-slate-300 bg-white'
                                  }`}>
                                    {isSelected && <div className="w-2.5 h-2.5 rounded-full bg-indigo-600" />}
                                  </div>
                                  <div className="min-w-0">
                                    <span className={`block text-xs font-black truncate ${isSelected ? 'text-white' : 'text-slate-900'}`}>
                                      {v.name}
                                    </span>
                                    {variantOut ? (
                                      <span className="text-[9px] font-bold block truncate text-rose-500">
                                        🚫 Sin stock suficiente
                                      </span>
                                    ) : v.recipe && v.recipe.length > 0 ? (
                                      <span className={`text-[9px] font-bold block truncate ${isSelected ? 'text-indigo-100' : 'text-slate-400'}`}>
                                        📦 {v.recipeMode === 'add' ? 'Base + ' : ''}{v.recipe.length} insumo(s)
                                      </span>
                                    ) : (
                                      <span className={`text-[9px] font-bold block truncate ${isSelected ? 'text-indigo-200' : 'text-indigo-500'}`}>
                                        ✓ Hereda receta base
                                      </span>
                                    )}
                                  </div>
                                </div>
                                <div className="text-right shrink-0">
                                  <span className={`font-mono text-xs sm:text-sm font-black block ${isSelected ? 'text-white' : 'text-indigo-600'}`}>
                                    {formatPrice(v.price)}
                                  </span>
                                  <span className={`font-mono text-[9px] font-bold block ${isSelected ? 'text-indigo-200' : 'text-slate-400'}`}>
                                    {formatBs(toBolivares(v.price))}
                                  </span>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Plato Armable: Pasos de Elección (Mesero) */}
                    {selectedItem.isCustomizable && selectedItem.customGroups && selectedItem.customGroups.length > 0 && (
                      <div className="bg-white rounded-3xl border border-emerald-200 p-5 shadow-2xs space-y-4">
                        <div className="flex items-center justify-between pb-2 border-b border-emerald-100">
                          <div className="flex items-center gap-2">
                            <span className="text-base">🛠️</span>
                            <div>
                              <span className="font-black text-xs text-emerald-950 uppercase tracking-wider block">
                                Plato Armable (Opciones a Elección)
                              </span>
                              <span className="text-[10px] text-emerald-800">
                                Selecciona las opciones para cada paso requerido.
                              </span>
                            </div>
                          </div>
                          <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                            {selectedItem.customGroups.length} Pasos
                          </span>
                        </div>

                        {selectedItem.customGroups.map((group, gIdx) => {
                          const selectedIds = selectedCustomChoices[group.id] || [];
                          const minReq = group.min || 0;
                          const maxPerm = group.max || 1;
                          const isComplete = selectedIds.length >= minReq && selectedIds.length <= maxPerm;

                          return (
                            <div
                              key={group.id || gIdx}
                              className={`p-4 rounded-2xl border-2 transition-all ${
                                isComplete
                                  ? 'bg-slate-50/60 border-slate-200/80'
                                  : 'bg-emerald-50/40 border-emerald-300'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2 mb-2">
                                <div className="flex items-center gap-2">
                                  <span className="w-5 h-5 rounded-full bg-emerald-600 text-white font-mono font-bold text-[11px] flex items-center justify-center shrink-0">
                                    {gIdx + 1}
                                  </span>
                                  <h5 className="font-black text-xs text-slate-900 uppercase tracking-wider">
                                    {group.name}
                                  </h5>
                                </div>

                                <span
                                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                    isComplete
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : 'bg-amber-100 text-amber-900'
                                  }`}
                                >
                                  {selectedIds.length} de {minReq === maxPerm ? `${minReq}` : `${minReq}-${maxPerm}`}
                                </span>
                              </div>

                              <p className="text-[10px] text-slate-500 mb-3">
                                {minReq === maxPerm
                                  ? `Elige exactamente ${minReq} opción(es):`
                                  : `Elige mínimo ${minReq} y hasta ${maxPerm} opción(es):`}
                              </p>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {group.options.map(opt => {
                                  const isSelected = selectedIds.includes(opt.id);
                                  const optStock = getCustomOptionStockAlert(opt, ingredients);
                                  const isOut = optStock.status === 'out_of_stock';

                                  return (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      disabled={isOut}
                                      onClick={() => {
                                        setSelectedCustomChoices(prev => {
                                          const current = prev[group.id] || [];
                                          if (isSelected) {
                                            return { ...prev, [group.id]: current.filter(id => id !== opt.id) };
                                          }
                                          if (maxPerm === 1) {
                                            return { ...prev, [group.id]: [opt.id] };
                                          }
                                          if (current.length < maxPerm) {
                                            return { ...prev, [group.id]: [...current, opt.id] };
                                          }
                                          return prev;
                                        });
                                      }}
                                      className={`flex items-center justify-between p-3 rounded-xl border-2 text-left transition-all ${
                                        isOut
                                          ? 'bg-slate-100 border-slate-200 text-slate-400 opacity-60 cursor-not-allowed'
                                          : isSelected
                                          ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs cursor-pointer'
                                          : 'bg-white border-slate-200/80 text-slate-800 hover:border-emerald-300 cursor-pointer'
                                      }`}
                                    >
                                      <div className="flex items-center gap-2 min-w-0 pr-2">
                                        <div
                                          className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                                            isSelected ? 'border-white bg-white' : 'border-slate-300 bg-white'
                                          }`}
                                        >
                                          {isSelected && <div className="w-2 h-2 rounded-full bg-emerald-600" />}
                                        </div>
                                        <div className="min-w-0">
                                          <span
                                            className={`block text-xs font-bold truncate ${
                                              isSelected ? 'text-white' : 'text-slate-900'
                                            }`}
                                          >
                                            {opt.name}
                                          </span>
                                          {isOut ? (
                                            <span className="text-[9px] font-bold text-rose-500 block">
                                              Agotado
                                            </span>
                                          ) : optStock.status === 'low_stock' ? (
                                            <span
                                              className={`text-[9px] font-bold block ${
                                                isSelected ? 'text-amber-200' : 'text-amber-600'
                                              }`}
                                            >
                                              {optStock.text}
                                            </span>
                                          ) : null}
                                        </div>
                                      </div>

                                      <div className="text-right shrink-0">
                                        <span
                                          className={`font-mono text-xs font-black block ${
                                            isSelected ? 'text-white' : 'text-emerald-700'
                                          }`}
                                        >
                                          {opt.price > 0 ? `+${formatPrice(opt.price)}` : 'Incluido'}
                                        </span>
                                      </div>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Personalizar Ingredientes (Quitar) */}
                    {(() => {
                      const effectiveRecipe = getEffectiveRecipeForVariant(selectedItem, selectedVariant);
                      if (!effectiveRecipe || effectiveRecipe.length === 0) return null;
                      return (
                        <div className="bg-white rounded-3xl border border-slate-200/80 p-5 shadow-2xs space-y-3">
                          <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                            <span className="font-black text-xs text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                              🍔 Personalizar Ingredientes
                            </span>
                            <span className="text-[10px] text-slate-400 font-bold">Desmarca para quitar</span>
                          </div>
                          
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {effectiveRecipe.map((ri) => {
                              const ing = ingredients.find(i => i.id === ri.ingredientId);
                              if (!ing) return null;
                              const isExcluded = excludedIds.includes(ri.ingredientId);
                              return (
                                <label 
                                  key={ri.ingredientId} 
                                  className={`flex items-center justify-between p-3 rounded-2xl border cursor-pointer select-none transition-all ${
                                    isExcluded 
                                      ? 'bg-rose-50/60 border-rose-200 text-rose-700 font-bold' 
                                      : 'bg-slate-50/70 border-slate-200/80 text-slate-800 hover:bg-slate-100/80'
                                  }`}
                                >
                                  <div className="flex items-center gap-2.5">
                                    <input 
                                      type="checkbox"
                                      checked={!isExcluded}
                                      onChange={() => {
                                        if (isExcluded) {
                                          setExcludedIds(prev => prev.filter(id => id !== ri.ingredientId));
                                        } else {
                                          setExcludedIds(prev => [...prev, ri.ingredientId]);
                                        }
                                      }}
                                      className="accent-slate-900 rounded border-slate-300 w-4 h-4 cursor-pointer"
                                    />
                                    <span className="text-xs font-bold">{ing.name}</span>
                                  </div>
                                  {isExcluded && (
                                    <span className="text-[9px] font-black uppercase text-rose-600 bg-rose-100 px-2 py-0.5 rounded-md">
                                      Sin {ing.name}
                                    </span>
                                  )}
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })()}

                    {/* Ingredientes Extras */}
                    {selectedItem.extras && selectedItem.extras.length > 0 && (
                      <div className="bg-white rounded-3xl border border-slate-200/80 p-5 shadow-2xs space-y-3">
                        <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                          <span className="font-black text-xs text-indigo-950 uppercase tracking-wider flex items-center gap-1.5">
                            🧀 Adicionales & Extras
                          </span>
                          <span className="text-[10px] text-indigo-600 font-bold bg-indigo-50 px-2 py-0.5 rounded-full">Opcional</span>
                        </div>

                        <div className="grid grid-cols-1 gap-2">
                          {selectedItem.extras.map((extra, idx) => {
                            const isSelected = selectedExtras.some(e => e.name === extra.name);
                            return (
                              <label 
                                key={idx} 
                                className={`flex items-center justify-between p-3 rounded-2xl border cursor-pointer select-none transition-all ${
                                  isSelected 
                                    ? 'bg-indigo-50 border-indigo-300 text-indigo-950 font-black shadow-2xs' 
                                    : 'bg-slate-50/70 border-slate-200/80 text-slate-800 hover:bg-slate-100'
                                }`}
                              >
                                <div className="flex items-center gap-2.5">
                                  <input 
                                    type="checkbox"
                                    checked={isSelected}
                                    onChange={() => {
                                      if (isSelected) {
                                        setSelectedExtras(prev => prev.filter(e => e.name !== extra.name));
                                      } else {
                                        setSelectedExtras(prev => [...prev, extra]);
                                      }
                                    }}
                                    className="accent-indigo-600 rounded border-indigo-300 w-4 h-4 cursor-pointer"
                                  />
                                  <span className="text-xs font-bold">{extra.name}</span>
                                </div>
                                <span className="text-xs font-black text-indigo-600 font-mono bg-indigo-100/80 px-2.5 py-0.5 rounded-lg">
                                  +{formatPrice(extra.price)}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* KDS Timing & Seat Selection Card */}
                    <div className="bg-white rounded-3xl border border-slate-200/80 p-5 shadow-2xs space-y-4">
                      <div>
                        <label className="block text-[11px] font-black text-slate-900 uppercase tracking-wider mb-2 flex items-center justify-between">
                          <span>🍽️ Tiempo de Entrega (Pase por Tiempos)</span>
                          <span className="text-[9px] text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md font-bold">KDS Avanzado</span>
                        </label>
                        <div className="grid grid-cols-4 gap-2">
                          {[
                            { id: 'starter', label: '🥗 Entrada' },
                            { id: 'main', label: '🥩 Fuerte' },
                            { id: 'dessert', label: '🍰 Postre' },
                            { id: 'beverage', label: '🍹 Bebida' }
                          ].map(c => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => setSelectedCourse(c.id as CourseType)}
                              className={`py-2.5 rounded-xl text-xs font-black transition-all border cursor-pointer ${
                                selectedCourse === c.id
                                  ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              {c.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                        <span className="text-xs font-bold text-slate-800">Estado de Envío:</span>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedCourseStatus('fired')}
                            className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                              selectedCourseStatus === 'fired'
                                ? 'bg-emerald-600 text-white shadow-2xs'
                                : 'bg-slate-100 text-slate-600 border border-slate-200'
                            }`}
                          >
                            🔥 Marchar Ya
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedCourseStatus('hold')}
                            className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                              selectedCourseStatus === 'hold'
                                ? 'bg-amber-500 text-slate-950 shadow-2xs'
                                : 'bg-slate-100 text-slate-600 border border-slate-200'
                            }`}
                          >
                            ⏳ En Espera
                          </button>
                        </div>
                      </div>

                      <div className="pt-2 border-t border-slate-100">
                        <label className="block text-[11px] font-black text-slate-900 uppercase tracking-wider mb-2">
                          💺 Asiento / Comensal
                        </label>
                        <div className="flex flex-wrap gap-2">
                          {[1, 2, 3, 4, 5, 6, 7, 8].map(s => (
                            <button
                              key={s}
                              type="button"
                              onClick={() => setSelectedSeatNumber(s)}
                              className={`w-9 h-9 rounded-xl text-xs font-black transition-all border cursor-pointer ${
                                selectedSeatNumber === s
                                  ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              {s}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                  </div>

                </div>
              </div>

              {/* STICKY BOTTOM ACTION FOOTER BAR */}
              <div className="p-4 sm:p-5 border-t border-slate-200/80 bg-white shrink-0 z-30 shadow-[0_-10px_30px_rgba(0,0,0,0.08)] flex items-center justify-between gap-4">
                {/* Quantity Controls */}
                <div className="flex items-center gap-3 bg-slate-100 rounded-2xl p-1.5 border border-slate-200/70">
                  <button 
                    onClick={() => setModalQty(prev => Math.max(1, prev - 1))}
                    className="w-10 h-10 rounded-xl bg-white flex items-center justify-center hover:bg-slate-50 active:scale-95 transition-all text-slate-700 shadow-2xs border border-slate-200 cursor-pointer"
                  >
                    <Minus size={16} />
                  </button>
                  <span className="font-black text-base w-8 text-center select-none font-mono">{modalQty}</span>
                  <button 
                    onClick={() => setModalQty(prev => prev + 1)}
                    className="w-10 h-10 rounded-xl bg-white flex items-center justify-center hover:bg-slate-50 active:scale-95 transition-all text-slate-700 shadow-2xs border border-slate-200 cursor-pointer"
                  >
                    <Plus size={16} />
                  </button>
                </div>

                {/* Confirm Addition Button */}
                {(() => {
                  const activeVariantStock = selectedVariant
                    ? getVariantStockAlert(selectedItem, selectedVariant, ingredients)
                    : getMenuItemStockAlert(selectedItem, ingredients);
                  const customGroups = selectedItem.isCustomizable ? (selectedItem.customGroups || []) : [];
                  const missingCustomGroup = customGroups.find(g => {
                    const selectedIds = selectedCustomChoices[g.id] || [];
                    return selectedIds.length < (g.min || 0);
                  });
                  const resolvedCustomOptions: SelectedCustomOption[] = customGroups.flatMap(g => {
                    const selectedIds = selectedCustomChoices[g.id] || [];
                    return selectedIds
                      .map(optId => g.options.find(o => o.id === optId))
                      .filter((o): o is NonNullable<typeof o> => Boolean(o))
                      .map(o => ({
                        groupId: g.id,
                        groupName: g.name,
                        optionId: o.id,
                        name: o.name,
                        price: Number(o.price || 0),
                        ...(o.ingredientId ? { ingredientId: o.ingredientId } : {}),
                        ...(o.quantity !== undefined && o.quantity !== null ? { quantity: Number(o.quantity) } : {})
                      }));
                  });
                  const isOutOfStock = activeVariantStock.status === 'out_of_stock';
                  const isAddDisabled = isOutOfStock || Boolean(missingCustomGroup);
                  return (
                    <button 
                      disabled={isAddDisabled}
                      onClick={() => {
                        const finalExclusions = excludedIds.map(id => ingredients.find(ing => ing.id === id)?.name).filter(Boolean);
                        const exclusionsText = finalExclusions.length > 0 ? `SIN: ${finalExclusions.join(', ')}` : '';
                        const finalNote = [exclusionsText, extraNote.trim()].filter(Boolean).join(' | ');

                        addToCart(
                          selectedItem, 
                          modalQty, 
                          finalNote, 
                          excludedIds, 
                          selectedCourse, 
                          selectedCourseStatus, 
                          selectedSeatNumber,
                          selectedExtras,
                          selectedVariant,
                          resolvedCustomOptions
                        );
                        setSelectedCustomChoices({});
                        setSelectedItem(null);
                        setSelectedVariant(null);
                      }}
                      className={`flex-1 py-4 px-6 rounded-2xl font-black text-sm flex items-center justify-center gap-3 transition-transform shadow-lg ${
                        isAddDisabled
                          ? 'bg-slate-200 text-slate-400 cursor-not-allowed shadow-none'
                          : 'bg-slate-900 hover:bg-black text-white hover:scale-[1.01] shadow-slate-900/20 cursor-pointer'
                      }`}
                    >
                      <span>
                        {isOutOfStock
                          ? 'Variante Agotada'
                          : missingCustomGroup
                            ? `Elige ${missingCustomGroup.name}`
                            : 'Agregar al Pedido'}
                      </span>
                      {!isAddDisabled && (
                        <>
                          <span className="opacity-40 font-normal">|</span>
                          <span className="font-mono text-emerald-400 font-extrabold">
                            {formatPrice(getCartEntryPrice({
                              item: selectedItem,
                              selectedExtras,
                              selectedVariant: selectedVariant || undefined,
                              selectedCustomOptions: resolvedCustomOptions
                            }) * modalQty)}
                          </span>
                        </>
                      )}
                    </button>
                  );
                })()}
              </div>

            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Modal for Itemized Split & Partial Payment by Consumption */}
      <AnimatePresence>
        {isPartialModalOpen && selectedTable && (
          <div className="absolute inset-0 z-50 bg-[#F8F9FA] flex flex-col overflow-hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="bg-[#F8F9FA] p-4 sm:p-6 w-full h-full relative flex flex-col overflow-hidden"
            >
              <div className="flex items-center gap-3 mb-4 shrink-0 pb-3 border-b border-slate-200">
                <button
                  onClick={() => setIsPartialModalOpen(false)}
                  className="px-3.5 py-2 bg-slate-200/80 hover:bg-slate-300 text-slate-800 rounded-xl font-bold text-xs flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <ArrowLeft size={16} />
                  <span>Atrás</span>
                </button>
                <div>
                  <div className="flex items-center gap-1.5 text-purple-600 font-extrabold text-xs uppercase tracking-wider">
                    <Scissors size={14} /> Pago por Consumo
                  </div>
                  <h3 className="text-lg font-black text-slate-900 leading-tight">
                    Seleccionar Ítems a Pagar
                  </h3>
                </div>
              </div>

              {/* Name input */}
              <div className="mb-4">
                <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-1">
                  Nombre de la Persona / Comensal
                </label>
                <div className="relative">
                  <UserCheck className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                  <input
                    type="text"
                    placeholder="Ej: Andrés"
                    value={partialPayerName}
                    onChange={e => setPartialPayerName(e.target.value)}
                    className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none focus:border-purple-600 transition-colors text-xs font-bold text-slate-800"
                  />
                </div>
              </div>

              {/* Quick select controls */}
              <div className="flex justify-between items-center mb-2 px-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Platos en la Cuenta ({activeOrders.length})
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const allMap: { [id: string]: number } = {};
                      activeOrders.forEach(o => { allMap[o.id] = o.quantity || 1; });
                      setPartialItemQuantities(allMap);
                    }}
                    className="text-[10px] font-bold text-indigo-600 hover:underline"
                  >
                    Seleccionar Todos
                  </button>
                  <span className="text-slate-300">|</span>
                  <button
                    type="button"
                    onClick={() => {
                      const zeroMap: { [id: string]: number } = {};
                      activeOrders.forEach(o => { zeroMap[o.id] = 0; });
                      setPartialItemQuantities(zeroMap);
                    }}
                    className="text-[10px] font-bold text-slate-400 hover:underline"
                  >
                    Deseleccionar
                  </button>
                </div>
              </div>

              {/* List of items */}
              <div className="flex-1 overflow-y-auto space-y-2 pr-1 my-2 max-h-[280px]">
                {activeOrders.map(order => {
                  const selectedQty = partialItemQuantities[order.id] || 0;
                  const maxQty = order.quantity || 1;
                  const unitPrice = order.price || 0;
                  const isSelected = selectedQty > 0;

                  return (
                    <div
                      key={order.id}
                      className={`p-3.5 rounded-2xl border transition-all flex items-center justify-between ${
                        isSelected ? 'bg-purple-50/60 border-purple-200 shadow-xs' : 'bg-slate-50 border-slate-100'
                      }`}
                    >
                      <div className="pr-2 min-w-0">
                        <div className="font-bold text-xs text-slate-800 truncate">{order.itemName}</div>
                        <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                          {formatPrice(unitPrice)} c/u {order.seatNumber ? `• 💺 Asiento ${order.seatNumber}` : ''}
                        </div>
                        {isSelected && (
                          <div className="text-[10px] font-black text-purple-700 mt-0.5">
                            Subtotal: {formatPrice(unitPrice * selectedQty)} {activeCurrency}
                          </div>
                        )}
                      </div>

                      {/* Quantity Controls */}
                      <div className="flex items-center gap-2 shrink-0">
                        <div className="flex items-center border border-slate-200 rounded-xl bg-white overflow-hidden shadow-xs">
                          <button
                            type="button"
                            onClick={() => setPartialItemQuantities(prev => ({ ...prev, [order.id]: Math.max(0, selectedQty - 1) }))}
                            className="px-2.5 py-1 text-slate-600 font-black hover:bg-slate-100 transition-colors"
                          >-</button>
                          <span className="px-2 text-xs font-black font-mono w-10 text-center">
                            {selectedQty}/{maxQty}
                          </span>
                          <button
                            type="button"
                            onClick={() => setPartialItemQuantities(prev => ({ ...prev, [order.id]: Math.min(maxQty, selectedQty + 1) }))}
                            className="px-2.5 py-1 text-slate-600 font-black hover:bg-slate-100 transition-colors"
                          >+</button>
                        </div>
                      </div>
                    </div>
                  );
                })}

                {activeOrders.length === 0 && (
                  <div className="p-8 text-center text-slate-400 italic text-xs">
                    No hay ítems consumidos registrados en esta cuenta.
                  </div>
                )}
              </div>

              {/* Summary Footer */}
              <div className="mt-4 pt-4 border-t border-slate-100 bg-slate-50/80 -mx-6 sm:-mx-8 -mb-6 sm:-mb-8 p-6 sm:p-8 rounded-b-[32px] space-y-4">
                <div className="bg-white p-4 rounded-2xl border border-slate-200/80 space-y-2">
                  <div className="flex justify-between items-center text-xs text-slate-600">
                    <span className="font-bold">Subtotal Platos ({partialTotalSelectedItems} ítems):</span>
                    <span className="font-mono font-bold text-slate-900">{formatPrice(partialSubtotal)} {activeCurrency}</span>
                  </div>

                  <div className="flex justify-between items-center text-xs pt-1 border-t border-slate-100">
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={includeTip}
                        onChange={e => setIncludeTip(e.target.checked)}
                        className="w-4 h-4 rounded text-purple-700 accent-purple-700 cursor-pointer"
                      />
                      <span className="font-bold text-slate-700">
                        + Servicio de Mesa ({servicePercent}%)
                      </span>
                    </label>
                    <span className="font-mono font-bold text-purple-700">{formatPrice(partialTip)}</span>
                  </div>

                  <div className="flex justify-between items-end pt-2 border-t border-slate-200">
                    <div>
                      <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 block">
                        Total Comensal ({activeCurrency})
                      </span>
                      <div className="text-2xl font-black text-slate-900">
                        {formatPrice(partialTotal)}
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 block">
                        En Bolívares
                      </span>
                      <div className="text-lg font-extrabold text-purple-800 font-mono">
                        {formatBs(toBolivares(partialTotal))}
                      </div>
                    </div>
                  </div>
                </div>

                {partialPaymentStep === 'select' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={handleMoveSelectedToNewPerson}
                      disabled={partialTotalSelectedItems === 0}
                      className="w-full bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-800 py-3.5 px-4 rounded-2xl font-bold text-xs flex items-center justify-center gap-2 transition-all border border-slate-200"
                    >
                      <Users size={16} /> Mover a Nueva Persona
                    </button>

                    <button
                      type="button"
                      onClick={() => setPartialPaymentStep('pay')}
                      disabled={partialTotalSelectedItems === 0}
                      className="w-full bg-purple-700 hover:bg-purple-800 disabled:opacity-40 text-white py-3.5 px-4 rounded-2xl font-bold text-xs flex items-center justify-center gap-2 transition-all shadow-md shadow-purple-200"
                    >
                      <CreditCard size={16} /> Cobrar Este Consumo
                    </button>
                  </div>
                ) : (
                  <div className="space-y-4 bg-white p-4 rounded-2xl border border-purple-100">
                    <div className="flex justify-between items-center pb-2 border-b border-slate-100">
                      <span className="text-xs font-bold text-slate-700">Procesando Pago de {partialPayerName || 'Comensal'}</span>
                      <button 
                        type="button" 
                        onClick={() => setPartialPaymentStep('select')}
                        className="text-[10px] font-bold text-purple-600 hover:underline"
                      >
                        ← Cambiar selección
                      </button>
                    </div>

                    {/* Payment Method Selector */}
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-2">Método de Pago</label>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {availablePaymentMethods.map(m => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => {
                              setPaymentMethod(m.id);
                              if (m.currency === 'COP' || m.id === 'pesos_cop' || m.type === 'pesos_cop') setPaymentCurrency('COP');
                              else if (m.currency === 'Bs') setPaymentCurrency('Bs');
                              else if (m.currency === 'EUR') setPaymentCurrency('EUR');
                              else if (m.currency === 'USDT') setPaymentCurrency('USDT');
                              else if (m.id === 'pago_movil' || m.id === 'punto') setPaymentCurrency('Bs');
                              else setPaymentCurrency('USD');
                            }}
                            className={`py-2 px-3 rounded-xl border text-[11px] font-bold transition-all ${paymentMethod === m.id ? 'bg-purple-900 text-white border-purple-900 shadow-xs' : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'}`}
                          >
                            {m.name}
                          </button>
                        ))}
                      </div>
                    </div>

                    {(paymentCurrency === 'COP' || paymentMethod === 'pesos_cop') && (
                      <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-center justify-between text-xs">
                        <span className="font-bold text-amber-900">🇨🇴 Total en Pesos (1 {currencySymbol} = {copRate.toLocaleString('es-CO')} COP):</span>
                        <span className="font-black text-amber-950 font-mono">{formatCOP(toCOP(partialTotal))}</span>
                      </div>
                    )}

                    {/* Reference & Receipt Image for Digital Payments */}
                    {(() => {
                      const partialMethodObj = availablePaymentMethods.find(m => m.id === paymentMethod);
                      const needsRef = partialMethodObj ? partialMethodObj.requiresReference : !['divisa', 'punto', 'credito', 'pesos_cop'].includes(paymentMethod);
                      return needsRef && paymentMethod !== 'credito';
                    })() && (
                      <div className="space-y-3">
                        <div>
                          <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-1">
                            Nro. de Referencia <span className="text-rose-500 font-bold">(Obligatorio)</span>
                          </label>
                          <input
                            type="text"
                            placeholder="Ej. 123456"
                            value={paymentRef}
                            onChange={e => setPaymentRef(e.target.value)}
                            className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-purple-600 text-xs font-mono font-bold"
                          />
                        </div>

                        <div>
                          <div className="flex justify-between items-center mb-1">
                            <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-400">
                              Foto / Captura Comprobante <span className="text-rose-500 font-bold">(Obligatorio)</span>
                            </label>
                            {receiptImage && (
                              <button type="button" onClick={() => setReceiptImage(null)} className="text-[9px] font-bold text-rose-500 hover:underline">
                                Eliminar
                              </button>
                            )}
                          </div>
                          <label className={`flex items-center justify-center p-3 border-2 border-dashed rounded-xl cursor-pointer transition-all ${receiptImage ? 'border-emerald-500 bg-emerald-50/30' : 'border-slate-200 hover:border-purple-600'}`}>
                            <input
                              type="file"
                              accept="image/*"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                const reader = new FileReader();
                                reader.onloadend = () => setReceiptImage(reader.result as string);
                                reader.readAsDataURL(file);
                              }}
                              className="hidden"
                            />
                            {receiptImage ? (
                              <div className="flex items-center gap-2">
                                <img src={receiptImage} alt="Comprobante" className="w-8 h-8 rounded object-cover border border-emerald-300" />
                                <span className="text-xs font-bold text-emerald-800">Comprobante Adjuntado ✓</span>
                              </div>
                            ) : (
                              <span className="text-xs font-bold text-slate-500">📷 Subir foto de pago</span>
                            )}
                          </label>
                        </div>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={handleProcessPartialPayment}
                      disabled={isProcessingPartialPayment || partialTotal <= 0}
                      className="w-full bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white py-3.5 px-4 rounded-2xl font-bold text-xs flex items-center justify-center gap-2 transition-all shadow-md shadow-emerald-200"
                    >
                      {isProcessingPartialPayment ? 'Procesando...' : `Confirmar Pago Parcial de ${formatPrice(partialTotal)}`}
                    </button>
                  </div>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Full Resolution Receipt Image Inline View */}
      {viewingReceiptModal && (
        <div className="absolute inset-0 z-[100] bg-[#F8F9FA] flex flex-col overflow-y-auto p-4 sm:p-8">
          <div className="max-w-3xl w-full mx-auto space-y-5">
            <div className="flex items-center justify-between gap-4 bg-white px-5 py-4 rounded-2xl border border-slate-200/80 shadow-xs">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setViewingReceiptModal(null)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-colors cursor-pointer"
                >
                  <ArrowLeft size={14} /> Volver
                </button>
                <h3 className="font-bold text-sm text-slate-800 flex items-center gap-1.5">
                  Comprobante de Pago
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setViewingReceiptModal(null)}
                className="bg-black text-white font-bold px-4 py-2 rounded-xl text-xs cursor-pointer"
              >
                Cerrar
              </button>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-950 flex items-center justify-center p-4">
              <img src={viewingReceiptModal} alt="Comprobante de Pago" className="max-w-full max-h-[75vh] object-contain rounded-xl" />
            </div>
          </div>
        </div>
      )}

      {/* Thermal Receipt Ticket Inline View (POS) */}
      {(viewingTicketData || isLoadingTicket) && (
        <div className="absolute inset-0 z-[110] bg-[#F8F9FA] overflow-y-auto overflow-x-hidden p-4 sm:p-8">
          <div className="max-w-lg w-full mx-auto space-y-5 pb-10">
            <div className="flex items-center justify-between gap-4 bg-white px-5 py-3.5 rounded-2xl border border-slate-200/80 shadow-xs print:hidden">
              <button
                type="button"
                onClick={() => {
                  if (!isLoadingTicket) setViewingTicketData(null);
                }}
                disabled={isLoadingTicket}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 font-bold text-xs transition-colors cursor-pointer"
              >
                <ArrowLeft size={14} /> Volver
              </button>
              <span className={`text-xs font-extrabold uppercase tracking-wider ${viewingTicketData?.isPreBill ? 'text-amber-700' : 'text-slate-500'}`}>
                {viewingTicketData?.isPreBill ? 'Pre-Cuenta / Por Cobrar (No Pagado)' : 'Ticket de Venta POS'}
              </span>
            </div>
            {isLoadingTicket && !viewingTicketData ? (
              <div className="bg-white rounded-3xl p-8 text-center border border-slate-200/80">
                <div className="w-9 h-9 border-4 border-slate-200 border-t-slate-900 rounded-full animate-spin mx-auto mb-3" />
                <p className="text-sm font-bold text-slate-700">
                  {viewingTicketData?.isPreBill ? 'Generando pre-cuenta...' : 'Generando ticket de la cuenta...'}
                </p>
              </div>
            ) : viewingTicketData ? (
              <ThermalReceiptTicket
                data={viewingTicketData}
                settings={settings}
                exchangeRate={exchangeRate}
                onClose={() => setViewingTicketData(null)}
              />
            ) : null}
          </div>
        </div>
      )}
      {/* POS Transfer / Merge Table Modal */}
      {posTransferSession && (
        <div className="fixed inset-0 lg:absolute lg:inset-0 z-[70] bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-md p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-black text-slate-900">Mover o Unir Mesa</h3>
                <p className="text-xs text-slate-500">
                  Origen: <strong>{formatTableLabel(posTransferSession.tableNumber || posTransferSession.tableId)}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPosTransferSession(null)}
                className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPosTransferAction('move')}
                className={`py-2.5 px-3 rounded-xl text-xs font-black border cursor-pointer transition-all ${
                  posTransferAction === 'move' ? 'bg-slate-900 text-white border-slate-900' : 'bg-slate-50 text-slate-600 border-slate-200'
                }`}
              >
                Mover a Mesa Libre
              </button>
              <button
                type="button"
                onClick={() => setPosTransferAction('merge')}
                className={`py-2.5 px-3 rounded-xl text-xs font-black border cursor-pointer transition-all ${
                  posTransferAction === 'merge' ? 'bg-slate-900 text-white border-slate-900' : 'bg-slate-50 text-slate-600 border-slate-200'
                }`}
              >
                Unir con Ocupada
              </button>
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1.5">
                Mesa de Destino
              </label>
              <select
                value={posTargetTableId}
                onChange={(e) => setPosTargetTableId(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs font-bold text-slate-800 outline-none focus:border-slate-900 cursor-pointer"
              >
                <option value="">-- Seleccionar Mesa --</option>
                {tables
                  .filter(t => t.id !== posTransferSession.tableId && String(t.number) !== String(posTransferSession.tableNumber))
                  .filter(t => posTransferAction === 'move' ? t.status === 'free' : t.status !== 'free')
                  .map(t => (
                    <option key={t.id} value={t.id}>
                      {formatTableLabel(t.number)} ({t.status === 'free' ? 'Libre' : 'Ocupada'})
                    </option>
                  ))}
              </select>
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPosTransferSession(null)}
                className="flex-1 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!posTargetTableId || isPosTransferring}
                onClick={handlePosExecuteTableTransfer}
                className="flex-1 py-3 rounded-xl bg-slate-950 hover:bg-black disabled:opacity-40 text-white text-xs font-black cursor-pointer"
              >
                {isPosTransferring ? 'Procesando...' : posTransferAction === 'move' ? 'Mover Comanda' : 'Unir Mesas'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* POS Cancel Table / Delivery Order Modal */}
      {waiterCancelModal && (
        <div className="fixed inset-0 z-[120] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle size={20} />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-black text-slate-900">
                  {waiterCancelModal.table.id.startsWith('delivery-')
                    ? 'Anular Pedido y Devolver Stock'
                    : `Anular ${formatTableLabel(waiterCancelModal.table.number)} y Liberar`}
                </h3>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Se anulará la comanda activa, se restaurará en Kardex el inventario ya descontado y{' '}
                  {waiterCancelModal.table.id.startsWith('delivery-')
                    ? 'el pedido saldrá de Cocina y Delivery.'
                    : 'la mesa quedará Libre.'}
                </p>
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1.5">
                Motivo de anulación (opcional)
              </label>
              <input
                type="text"
                value={waiterCancelModal.reason}
                onChange={e =>
                  setWaiterCancelModal(prev => (prev ? { ...prev, reason: e.target.value } : null))
                }
                placeholder="Ej. Cliente se retiró / Pedido duplicado"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-medium text-slate-800 outline-none focus:border-slate-900"
              />
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                disabled={waiterCancelModal.isSubmitting}
                onClick={() => setWaiterCancelModal(null)}
                className="flex-1 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                Volver
              </button>
              <button
                type="button"
                disabled={waiterCancelModal.isSubmitting}
                onClick={executeWaiterCancelSession}
                className="flex-1 py-3 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-black cursor-pointer"
              >
                {waiterCancelModal.isSubmitting ? 'Anulando...' : 'Confirmar Anulación'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Floating Non-Blocking Toast */}
      {waiterToast && (
        <div
          className={`fixed top-5 right-5 z-[130] max-w-sm px-4 py-3 rounded-2xl shadow-xl border text-xs font-bold flex items-center gap-2.5 ${
            waiterToast.type === 'error'
              ? 'bg-rose-600 text-white border-rose-500'
              : waiterToast.type === 'info'
                ? 'bg-slate-900 text-white border-slate-800'
                : 'bg-emerald-600 text-white border-emerald-500'
          }`}
        >
          <span>{waiterToast.message}</span>
          <button
            type="button"
            onClick={() => setWaiterToast(null)}
            className="opacity-80 hover:opacity-100 cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
