import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { inventoryService } from '../services/inventoryService';
import { 
  LogOut, 
  ShoppingBag, 
  MapPin, 
  User as UserIcon, 
  CheckCircle2, 
  Navigation, 
  ArrowLeft,
  ArrowRight, 
  Phone, 
  Search, 
  Trash2, 
  ChevronRight, 
  Clock, 
  Check, 
  CreditCard,
  KeyRound,
  Sparkles,
  Info,
  Minus,
  Plus,
  X,
  UserCheck,
  Download,
  MessageCircle,
  ExternalLink,
  Upload,
  Truck,
  Ticket,
  Tag,
  Zap,
  Flame,
  Percent,
  ShieldCheck,
  Lock,
  Eye,
  EyeOff,
  Mail,
  Instagram,
  Globe,
  Share2
} from 'lucide-react';
import { collection, addDoc, doc, updateDoc, onSnapshot, query, where, getDocs } from 'firebase/firestore';
import { db, auth } from '../lib/firebase';
import { signInAnonymously } from 'firebase/auth';
import { useRestaurantData, DEFAULT_DELIVERY_ZONES, DEFAULT_PAYMENT_METHODS } from '../hooks/useRestaurantData';
import { logAction } from '../lib/logger';
import { MenuItem, MenuItemVariant, ExtraOption, Coupon, FlashDeal, SelectedCustomOption, CustomDishGroup, CustomDishOption } from '../types';
import { DivisaCashCalculator } from '../components/DivisaCashCalculator';
import type { ChangeCurrency, ChangeMethod } from '../lib/vueltoHelper';
import { findAccountsForMethod, normalizeMethodCode } from '../lib/financeAccounts';
import PromotionsBanner from '../components/PromotionsBanner';
import FlashDealsBanner from '../components/FlashDealsBanner';
import { getMenuItemStockAlert, getVariantStockAlert, getEffectiveRecipeForVariant, getMenuItemPriceSummary, getCustomOptionStockAlert } from '../lib/stockUtils';
import { formatTableLabel, resolveMenuItemImage } from '../lib/tableUtils';
import { useCurrency } from '../context/CurrencyContext';
import { loginStaff, verifyStaffEmail } from '../lib/authService';
import { updateSEOMetadata } from '../lib/seo';
import ShareDishModal from '../components/ShareDishModal';
import ThermalReceiptTicket, { ThermalReceiptData } from '../components/ThermalReceiptTicket';
import { sanitizeExternalHttpUrl } from '../lib/urlUtils';

export default function ClientView({ onLogout }: { onLogout: () => void }) {
  const { menu, isMenuLoading, settings, promotions, ingredients, tables, activeSessions, coupons, flashDeals, financeAccounts } = useRestaurantData();
  const { 
    activeCurrency, 
    rates, 
    currentRate, 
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

  const formatSocialUrl = (type: 'instagram' | 'tiktok' | 'whatsapp' | 'facebook' | 'website', val: string) => {
    if (!val) return '';
    const trimmed = val.trim();
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      return sanitizeExternalHttpUrl(trimmed) || '';
    }

    if (type === 'instagram') {
      const clean = trimmed.replace(/^@/, '');
      return sanitizeExternalHttpUrl(`https://instagram.com/${clean}`) || '';
    }
    if (type === 'tiktok') {
      const clean = trimmed.replace(/^@/, '');
      return sanitizeExternalHttpUrl(`https://tiktok.com/@${clean}`) || '';
    }
    if (type === 'whatsapp') {
      const clean = trimmed.replace(/[^0-9]/g, '');
      return clean ? `https://wa.me/${clean}` : '';
    }
    if (type === 'facebook') {
      return sanitizeExternalHttpUrl(`https://facebook.com/${trimmed}`) || '';
    }
    if (type === 'website') {
      return sanitizeExternalHttpUrl(trimmed) || '';
    }
    return '';
  };

  const bgTheme = (settings as any)?.bgTheme || localStorage.getItem('restaurant_bg_theme') || 'kinetic';
  const sidebarTheme = (settings as any)?.sidebarTheme || localStorage.getItem('restaurant_sidebar_theme') || 'minimalist';
  const brandColor = (settings as any)?.brandColor || localStorage.getItem('restaurant_brand_color') || '#2563eb';

  const isDarkClient = bgTheme === 'dark_luxury' || sidebarTheme === 'dark';

  useEffect(() => {
    if (isDarkClient) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDarkClient]);

  // Retrieve table parameter from URL to support QR self-service across all routing formats
  const tableIdParam = useMemo(() => {
    try {
      // 1. Check window.location.search
      const searchParams = new URLSearchParams(window.location.search);
      let found = searchParams.get('table') || searchParams.get('mesa') || searchParams.get('tableId');
      if (found) return found;

      // 2. Check window.location.hash
      if (window.location.hash && window.location.hash.includes('?')) {
        const hashSearch = window.location.hash.split('?')[1];
        const hashParams = new URLSearchParams(hashSearch);
        found = hashParams.get('table') || hashParams.get('mesa') || hashParams.get('tableId');
        if (found) return found;
      }

      // 3. Fallback regex search on full href
      const match = window.location.href.match(/[?&](table|mesa|tableId)=([^&]+)/i);
      if (match && match[2]) {
        return decodeURIComponent(match[2]);
      }
    } catch (err) {
      console.error('Error parsing table parameter:', err);
    }
    return null;
  }, []);

  const qrTable = useMemo(() => {
    if (!tableIdParam || !tables || tables.length === 0) return null;
    const cleanParam = tableIdParam.toString().trim().toLowerCase();
    return tables.find(t => {
      if (t.id && t.id.toString().toLowerCase() === cleanParam) return true;
      if (t.number !== undefined && t.number.toString().toLowerCase() === cleanParam) return true;
      if (t.number !== undefined && `mesa-${t.number}`.toLowerCase() === cleanParam) return true;
      if (t.number !== undefined && `mesa ${t.number}`.toLowerCase() === cleanParam) return true;
      if (t.number !== undefined && `mesa_${t.number}`.toLowerCase() === cleanParam) return true;
      return false;
    }) || null;
  }, [tableIdParam, tables]);

  // Real-time table session monitoring
  const currentTableSession = useMemo(() => {
    if (!qrTable || !activeSessions) return null;
    return activeSessions.find(s =>
      s.status === 'active' &&
      (
        s.tableId === qrTable.id ||
        (qrTable.number !== undefined && (s.tableNumber === qrTable.number || s.tableId === `table-${qrTable.number}`))
      )
    ) || null;
  }, [qrTable, activeSessions]);

  const [tableOrders, setTableOrders] = useState<any[]>([]);

  useEffect(() => {
    if (!currentTableSession?.id) {
      setTableOrders([]);
      return;
    }
    const unsub = onSnapshot(
      collection(db, 'sessions', currentTableSession.id, 'accounts', 'default', 'orders'),
      (snap) => {
        setTableOrders(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      }
    );
    return () => unsub();
  }, [currentTableSession?.id]);

  const activeTableOrders = useMemo(
    () => tableOrders.filter(o => o.status !== 'cancelled' && o.status !== 'rejected'),
    [tableOrders]
  );

  const tableSubtotalUSD = useMemo(
    () => activeTableOrders.reduce((sum, o) => sum + ((Number(o.price) || 0) * (Number(o.quantity) || 1)), 0),
    [activeTableOrders]
  );

  const tableDiscountUSD = useMemo(() => {
    const rawDiscount = Number(currentTableSession?.couponDiscountUSD || 0);
    if (!rawDiscount || rawDiscount <= 0) return 0;
    return Math.min(rawDiscount, tableSubtotalUSD);
  }, [currentTableSession?.couponDiscountUSD, tableSubtotalUSD]);

  const tableTotalUSD = Math.max(0, tableSubtotalUSD - tableDiscountUSD);

  // Shopping Cart State
  const [cart, setCart] = useState<{
    item: MenuItem;
    qty: number;
    note?: string;
    excludedIngredientIds?: string[];
    selectedExtras?: ExtraOption[];
    selectedVariant?: MenuItemVariant;
    selectedCustomOptions?: SelectedCustomOption[];
  }[]>([]);
  const [selectedExtras, setSelectedExtras] = useState<ExtraOption[]>([]);
  const [excludedIds, setExcludedIds] = useState<string[]>([]);
  const [extraNote, setExtraNote] = useState<string>('');
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [category, setCategory] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [showUnavailableItems, setShowUnavailableItems] = useState(false);
  
  // Checkout Wizard State
  const [isOrdering, setIsOrdering] = useState(false);
  const [deliveryType, setDeliveryType] = useState<'delivery' | 'pickup'>('delivery');
  const [selectedZoneId, setSelectedZoneId] = useState<string>('');
  const [isZonesModalOpen, setIsZonesModalOpen] = useState<boolean>(false);
  const [isEditingDeliveryInCheckout, setIsEditingDeliveryInCheckout] = useState(false);
  const [deliveryReference, setDeliveryReference] = useState<string>('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [whatsappLocation, setWhatsappLocation] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<string>('pago_movil');
  const [paymentReference, setPaymentReference] = useState('');
  const [paymentReceiptImage, setPaymentReceiptImage] = useState<string | null>(null);
  const [isUploadingReceipt, setIsUploadingReceipt] = useState(false);

  const activeFinanceAccounts = useMemo(
    () => (financeAccounts || []).filter(a => a.isActive !== false),
    [financeAccounts]
  );

  const availableClientPaymentMethods = useMemo(() => {
    const rawList =
      Array.isArray((settings as any)?.paymentMethodsList) && (settings as any).paymentMethodsList.length > 0
        ? (settings as any).paymentMethodsList
        : DEFAULT_PAYMENT_METHODS;
    const legacyPm = (settings as any)?.paymentMethods || {};
    return rawList.filter((m: any) => {
      if (m.enabled === false) return false;
      const norm = normalizeMethodCode(m.id);
      if (norm === 'credito' || norm === 'saldo_favor') return false;
      if (norm === 'punto' && deliveryType === 'delivery') return false;
      // Respect legacy toggle flags only when paymentMethodsList wasn't explicitly saved
      if (!Array.isArray((settings as any)?.paymentMethodsList)) {
        if (norm === 'pago_movil' && legacyPm.pagoMovil === false) return false;
        if (norm === 'zelle' && legacyPm.zelle === false) return false;
        if (norm === 'cash' && legacyPm.cash === false) return false;
      }
      return true;
    });
  }, [settings, deliveryType]);

  const selectedClientMethodObj = useMemo(
    () => availableClientPaymentMethods.find((m: any) => m.id === paymentMethod) || availableClientPaymentMethods[0],
    [availableClientPaymentMethods, paymentMethod]
  );
  const normClientMethod = normalizeMethodCode(paymentMethod);
  const isCashUSDMethod = normClientMethod === 'cash';
  const isCopMethodSelected =
    normClientMethod === 'pesos_cop' || selectedClientMethodObj?.currency === 'COP' || selectedClientMethodObj?.type === 'pesos_cop';
  const isCopMethodEnabled = useMemo(
    () => availableClientPaymentMethods.some((m: any) => normalizeMethodCode(m.id) === 'pesos_cop' || m.currency === 'COP'),
    [availableClientPaymentMethods]
  );
  const copRequiresReference = selectedClientMethodObj?.requiresReference === true;
  const paymentRequiresProof =
    !isCashUSDMethod &&
    normClientMethod !== 'efectivo_bs' &&
    (selectedClientMethodObj ? selectedClientMethodObj.requiresReference === true : !isCopMethodSelected);

  // Divisa / Cash Calculator State
  const [cashReceivedUSD, setCashReceivedUSD] = useState<number>(0);
  const [changeCurrency, setChangeCurrency] = useState<ChangeCurrency>('USD');
  const [changeMethod, setChangeMethod] = useState<ChangeMethod>('efectivo_usd');
  const [vueltoPhone, setVueltoPhone] = useState('');
  const [vueltoBank, setVueltoBank] = useState(settings?.pagoMovilBanco || 'Banesco');
  const [vueltoIdNumber, setVueltoIdNumber] = useState('');
  const [vueltoRef, setVueltoRef] = useState('');
  const [changePaymentMethodId, setChangePaymentMethodId] = useState('');
  const [changePaymentMethodName, setChangePaymentMethodName] = useState('');

  // Selected item details modal state
  const [selectedItem, setSelectedItem] = useState<MenuItem | null>(null);
  const [selectedVariant, setSelectedVariant] = useState<MenuItemVariant | null>(null);
  const [selectedCustomChoices, setSelectedCustomChoices] = useState<{ [groupId: string]: string[] }>({});
  const [modalQty, setModalQty] = useState(1);
  const [confirmUnlinkTracker, setConfirmUnlinkTracker] = useState(false);

  const openItemDetail = (item: MenuItem) => {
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
  };

  // Sharing State & Clipboard Copy Feedback
  const [sharingItem, setSharingItem] = useState<MenuItem | null>(null);
  const [copiedDishId, setCopiedDishId] = useState<string | null>(null);

  const activeSEOItem = selectedItem || sharingItem;

  // Sync SEO Head & OpenGraph metadata dynamically
  useEffect(() => {
    if (activeSEOItem) {
      const baseUrl = typeof window !== 'undefined' ? (window.location.origin + window.location.pathname) : '';
      const dishUrl = `${baseUrl}?dish=${activeSEOItem.id}`;

      updateSEOMetadata({
        title: `${activeSEOItem.name} - ${formatPrice(activeSEOItem.price)}`,
        description: activeSEOItem.description || settings?.slogan || 'Ordena este plato directo en nuestro menú digital.',
        image: activeSEOItem.image || settings?.logoUrl,
        url: dishUrl,
        type: 'product',
        restaurantName: settings?.restaurantName,
        slogan: settings?.slogan,
        logoUrl: settings?.logoUrl,
        price: activeSEOItem.price,
        currency: 'USD',
        category: activeSEOItem.category
      });
    } else {
      updateSEOMetadata({
        restaurantName: settings?.restaurantName,
        slogan: settings?.slogan,
        logoUrl: settings?.logoUrl
      });
    }
  }, [selectedItem, sharingItem, settings?.restaurantName, settings?.slogan, settings?.logoUrl, formatPrice]);

  // Handle direct share action: copies link with metadata & opens share modal
  const handleShareDish = async (item: MenuItem, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();

    const baseUrl = typeof window !== 'undefined' ? (window.location.origin + window.location.pathname) : '';
    const shareUrl = `${baseUrl}?dish=${item.id}`;

    // Inject OpenGraph meta tags into <head>
    updateSEOMetadata({
      title: `${item.name} - ${formatPrice(item.price)}`,
      description: item.description || settings?.slogan || 'Ordena este plato directo en nuestro menú digital.',
      image: item.image || settings?.logoUrl,
      url: shareUrl,
      type: 'product',
      restaurantName: settings?.restaurantName,
      slogan: settings?.slogan,
      logoUrl: settings?.logoUrl,
      price: item.price,
      currency: 'USD',
      category: item.category
    });

    // Copy link to clipboard
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedDishId(item.id);
      setTimeout(() => setCopiedDishId(null), 2500);
    } catch (err) {
      const el = document.createElement('textarea');
      el.value = shareUrl;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      setCopiedDishId(item.id);
      setTimeout(() => setCopiedDishId(null), 2500);
    }

    setSharingItem(item);
  };

  // Deep Link Handling for shared dish URLs (?dish=ITEM_ID)
  useEffect(() => {
    if (menu && menu.length > 0) {
      const searchParams = new URLSearchParams(window.location.search);
      const dishParam = searchParams.get('dish') || searchParams.get('dishId') || searchParams.get('plato');
      if (dishParam) {
        const found = menu.find(m => m.id === dishParam);
        if (found) {
          openItemDetail(found);
        }
      }
    }
  }, [menu]);

  // Coupon & Marketing State
  const [couponCodeInput, setCouponCodeInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<Coupon | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [couponSuccess, setCouponSuccess] = useState<string | null>(null);

  const handleClientReceiptImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploadingReceipt(true);
    const reader = new FileReader();
    reader.onloadend = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;
        const maxDim = 800;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, width, height);
          setPaymentReceiptImage(canvas.toDataURL('image/jpeg', 0.7));
        } else {
          setPaymentReceiptImage(reader.result as string);
        }
        setIsUploadingReceipt(false);
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  };

  // Voucher / Receipt Success State (Delivery & Pickup only)
  const [submittedVoucher, setSubmittedVoucher] = useState<{
    id: string;
    customerName: string;
    customerPhone: string;
    deliveryType: 'delivery' | 'pickup';
    customerAddress: string;
    whatsappLocation: string;
    deliveryZoneName?: string;
    deliveryFee?: number;
    deliveryReference?: string;
    paymentMethod: string;
    paymentCurrency?: string;
    amountCOP?: number;
    copRateUsed?: number;
    paymentReference: string;
    paymentReceiptImage?: string | null;
    items: { name: string; qty: number; price: number }[];
    totalAmount: number;
    subtotalAmount: number;
    timestamp: string;
  } | null>(null);

  // QR Dine-In Round Feedback & Optional Pre-Cuenta State
  const [qrOrderFeedback, setQrOrderFeedback] = useState<{
    itemsCount: number;
    roundTotalUSD: number;
    customerName: string;
    timestamp: string;
  } | null>(null);
  const [qrSubmitError, setQrSubmitError] = useState<string | null>(null);
  const [qrPreBillData, setQrPreBillData] = useState<ThermalReceiptData | null>(null);

  // Auto-fill diner name on QR table from active session or saved local preference
  useEffect(() => {
    if (!qrTable) return;
    if (customerName.trim()) return;
    const sessionName = (currentTableSession?.customerName || '').trim();
    if (sessionName && sessionName.toLowerCase() !== 'cliente en mesa' && sessionName.toLowerCase() !== `mesa ${qrTable.number}`) {
      setCustomerName(sessionName);
      return;
    }
    try {
      const saved = localStorage.getItem(`qr_customer_name_${qrTable.id}`);
      if (saved && saved.trim()) {
        setCustomerName(saved.trim());
      }
    } catch {
      // ignore storage errors
    }
  }, [qrTable?.id, qrTable?.number, currentTableSession?.customerName, customerName]);

  // Live Tracker drawer state
  const [isTrackerDrawerOpen, setIsTrackerDrawerOpen] = useState(false);

  // Active tracked session
  const [trackedSessionId, setTrackedSessionId] = useState<string | null>(
    localStorage.getItem('tracked_delivery_session_id')
  );
  const [trackedSession, setTrackedSession] = useState<any | null>(null);
  const [trackedOrders, setTrackedOrders] = useState<any[]>([]);

  // Staff Login Modal State (Secure Enterprise Portal)
  const [isStaffLoginOpen, setIsStaffLoginOpen] = useState(false);
  const [staffAuthStep, setStaffAuthStep] = useState<1 | 2>(1);
  const [staffVerifiedAccount, setStaffVerifiedAccount] = useState<{ name?: string; role?: string } | null>(null);
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [pin, setPin] = useState('');
  const [loginError, setLoginError] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [attemptsRemaining, setAttemptsRemaining] = useState<number | null>(null);
  const [lockoutInfo, setLockoutInfo] = useState<{ isLocked: boolean; remainingMinutes?: number; remainingSeconds?: number } | null>(null);

  // Submitting state to prevent double clicks/submissions
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Real-time listener for current order session
  useEffect(() => {
    if (!trackedSessionId) {
      setTrackedSession(null);
      setTrackedOrders([]);
      return;
    }

    const unsub = onSnapshot(doc(db, 'sessions', trackedSessionId), (docSnap) => {
      if (docSnap.exists()) {
        setTrackedSession({ id: docSnap.id, ...docSnap.data() });
      } else {
        // Session was deleted or finished
        setTrackedSession(null);
        setTrackedOrders([]);
        localStorage.removeItem('tracked_delivery_session_id');
        setTrackedSessionId(null);
      }
    }, (err) => {
      console.error('Error tracking session:', err);
    });

    // Subcollection listener for session order items
    const ordersRef = collection(db, 'sessions', trackedSessionId, 'accounts', 'default', 'orders');
    const unsubOrders = onSnapshot(ordersRef, (snap) => {
      const ordersList = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setTrackedOrders(ordersList);
    }, (err) => {
      console.error('Error tracking session orders:', err);
    });

    return () => {
      unsub();
      unsubOrders();
    };
  }, [trackedSessionId]);

  // Auto-clear tracker after it's been completed or closed for a while (e.g. 20 seconds)
  useEffect(() => {
    if (trackedSession && (trackedSession.status === 'completed' || trackedSession.status === 'closed')) {
      const timer = setTimeout(() => {
        localStorage.removeItem('tracked_delivery_session_id');
        setTrackedSessionId(null);
        setTrackedSession(null);
      }, 20000); // 20 seconds of showing final status before auto-clearing
      return () => clearTimeout(timer);
    }
  }, [trackedSession]);

  // Synchronize default delivery type based on restaurant settings
  useEffect(() => {
    if (settings) {
      if (settings.deliveryEnabled === false && settings.pickupEnabled !== false) {
        setDeliveryType('pickup');
      } else if (settings.pickupEnabled === false && settings.deliveryEnabled !== false) {
        setDeliveryType('delivery');
      }
    }
  }, [settings]);

  // Synchronize default payment method based on enabled settings.paymentMethodsList
  useEffect(() => {
    if (availableClientPaymentMethods.length > 0) {
      const stillEnabled = availableClientPaymentMethods.some((m: any) => m.id === paymentMethod);
      if (!stillEnabled) {
        setPaymentMethod(availableClientPaymentMethods[0].id);
      }
    }
  }, [availableClientPaymentMethods, paymentMethod]);

  const { isRestaurantOpen, restaurantCloseReason } = useMemo(() => {
    if (!settings) return { isRestaurantOpen: true, restaurantCloseReason: '' };
    
    // 1. Check store status manual override
    if (settings.storeStatus === 'open') {
      return { isRestaurantOpen: true, restaurantCloseReason: '' };
    }
    if (settings.storeStatus === 'closed') {
      return { isRestaurantOpen: false, restaurantCloseReason: 'La tienda online está cerrada temporalmente por el administrador.' };
    }
    
    // 2. If automatic status or default, evaluate based on menu blocks schedule
    if (settings.storeStatus === 'auto' || !settings.storeStatus) {
      const now = new Date();
      const currentHours = String(now.getHours()).padStart(2, '0');
      const currentMinutes = String(now.getMinutes()).padStart(2, '0');
      const currentTimeString = `${currentHours}:${currentMinutes}`;
      
      const bStart = (settings as any).breakfastStart || '06:00';
      const bEnd = (settings as any).breakfastEnd || '09:00';
      const lStart = (settings as any).lunchStart || '11:00';
      const lEnd = (settings as any).lunchEnd || '15:00';
      const dStart = (settings as any).dinnerStart || '18:00';
      const dEnd = (settings as any).dinnerEnd || '23:00';

      const checkInBlock = (start: string, end: string) => {
        if (start <= end) {
          return currentTimeString >= start && currentTimeString <= end;
        } else {
          // Overnight scheduling
          return currentTimeString >= start || currentTimeString <= end;
        }
      };

      const isBreakfastNow = checkInBlock(bStart, bEnd);
      const isLunchNow = checkInBlock(lStart, lEnd);
      const isDinnerNow = checkInBlock(dStart, dEnd);

      const isOpenNow = isBreakfastNow || isLunchNow || isDinnerNow;
      
      if (!isOpenNow) {
        return { 
          isRestaurantOpen: false, 
          restaurantCloseReason: `Fuera del horario de atención al público. Atendemos de Desayuno (${bStart} a ${bEnd}), Almuerzo (${lStart} a ${lEnd}) y Cena (${dStart} a ${dEnd}).` 
        };
      }
    }
    
    return { isRestaurantOpen: true, restaurantCloseReason: '' };
  }, [settings]);

  const getMenuItemAvailability = (item: MenuItem): { isAvailable: boolean; timingLabel?: string } => {
    const type = item.scheduleType || 'always';
    if (type === 'always') return { isAvailable: true };
    
    const now = new Date();
    const currentHours = String(now.getHours()).padStart(2, '0');
    const currentMinutes = String(now.getMinutes()).padStart(2, '0');
    const currentTimeString = `${currentHours}:${currentMinutes}`;
    
    let start = '';
    let end = '';
    let label = '';
    
    if (type === 'breakfast') {
      start = (settings as any)?.breakfastStart || '06:00';
      end = (settings as any)?.breakfastEnd || '09:00';
      label = `Desayuno (${start} - ${end})`;
    } else if (type === 'lunch') {
      start = (settings as any)?.lunchStart || '11:00';
      end = (settings as any)?.lunchEnd || '15:00';
      label = `Almuerzo (${start} - ${end})`;
    } else if (type === 'dinner') {
      start = (settings as any)?.dinnerStart || '18:00';
      end = (settings as any)?.dinnerEnd || '23:00';
      label = `Cena (${start} - ${end})`;
    } else if (type === 'custom') {
      start = item.availableFrom || '08:00';
      end = item.availableTo || '22:00';
      label = `Especial (${start} - ${end})`;
    }
    
    let isAvailable = false;
    if (start <= end) {
      isAvailable = currentTimeString >= start && currentTimeString <= end;
    } else {
      isAvailable = currentTimeString >= start || currentTimeString <= end;
    }
    
    return { isAvailable, timingLabel: label };
  };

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

  // Handle addition to cart
  const addToCart = (
    item: MenuItem, 
    qty: number = 1, 
    note: string = '', 
    excludedIngredientIds: string[] = [],
    selectedExtras: ExtraOption[] = [],
    variant?: MenuItemVariant | null,
    selectedCustomOptions: SelectedCustomOption[] = []
  ) => {
    const resolvedVariant = variant || undefined;
    setCart(prev => {
      const existing = prev.find(i => 
        i.item.id === item.id && 
        (i.selectedVariant?.id || null) === (resolvedVariant?.id || null) &&
        (i.note || '') === note && 
        JSON.stringify(i.excludedIngredientIds || []) === JSON.stringify(excludedIngredientIds) &&
        JSON.stringify(i.selectedExtras || []) === JSON.stringify(selectedExtras) &&
        JSON.stringify(i.selectedCustomOptions || []) === JSON.stringify(selectedCustomOptions)
      );
      if (existing) {
        return prev.map(i => 
          (i.item.id === item.id && 
           (i.selectedVariant?.id || null) === (resolvedVariant?.id || null) &&
           (i.note || '') === note && 
           JSON.stringify(i.excludedIngredientIds || []) === JSON.stringify(excludedIngredientIds) &&
           JSON.stringify(i.selectedExtras || []) === JSON.stringify(selectedExtras) &&
           JSON.stringify(i.selectedCustomOptions || []) === JSON.stringify(selectedCustomOptions))
            ? { ...i, qty: i.qty + qty }
            : i
        );
      }
      return [...prev, { item, qty, note, excludedIngredientIds, selectedExtras, selectedVariant: resolvedVariant, selectedCustomOptions }];
    });
  };

  const updateCartQty = (index: number, delta: number) => {
    setCart(prev => {
      return prev.map((item, idx) => {
        if (idx === index) {
          const newQty = item.qty + delta;
          return newQty > 0 ? { ...item, qty: newQty } : null;
        }
        return item;
      }).filter(Boolean) as {
        item: MenuItem;
        qty: number;
        note?: string;
        excludedIngredientIds?: string[];
        selectedExtras?: ExtraOption[];
        selectedVariant?: MenuItemVariant;
        selectedCustomOptions?: SelectedCustomOption[];
      }[];
    });
  };

  // Get matching category emoji
  const getCategoryEmoji = (catName: string) => {
    const name = catName.toLowerCase();
    if (name.includes('burg') || name.includes('hambur')) return '🍔';
    if (name.includes('perr') || name.includes('dog')) return '🌭';
    if (name.includes('beb') || name.includes('refres') || name.includes('soda')) return '🥤';
    if (name.includes('pap') || name.includes('acompañ')) return '🍟';
    if (name.includes('post') || name.includes('dulc')) return '🍰';
    return '🍕';
  };

  const categories: string[] = ['All'];
  menu.forEach(item => {
    if (item.category && !categories.includes(item.category)) {
      categories.push(item.category);
    }
  });

  const handlePromoClick = (filterCategory: string, filterQuery: string) => {
    const matchedCategory = categories.find(
      cat => cat.toLowerCase().includes(filterCategory.toLowerCase())
    );
    
    if (filterCategory === 'All') {
      setCategory('All');
    } else if (matchedCategory) {
      setCategory(matchedCategory);
    } else {
      setCategory('All');
    }
    
    setSearchQuery(filterQuery);
    
    setTimeout(() => {
      const element = document.getElementById('menu-listings');
      if (element) {
        element.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 100);
  };

  const filteredMenu = menu.filter(item => {
    const matchesCategory = category === 'All' || item.category === category;
    const matchesSearch = item.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
                          item.category.toLowerCase().includes(searchQuery.toLowerCase());
    
    const { isAvailable } = getMenuItemAvailability(item);
    const matchesSchedule = showUnavailableItems || isAvailable;
    
    return matchesCategory && matchesSearch && matchesSchedule;
  });

  const cartTotal = cart.reduce((acc, entry) => acc + (getCartEntryPrice(entry) * entry.qty), 0);

  const deliveryZones = useMemo(() => {
    if (settings?.deliveryZones && settings.deliveryZones.length > 0) {
      return settings.deliveryZones;
    }
    return DEFAULT_DELIVERY_ZONES;
  }, [settings?.deliveryZones]);

  const activeDeliveryZone = useMemo(() => {
    return deliveryZones.find(z => z.id === selectedZoneId) || deliveryZones[0];
  }, [deliveryZones, selectedZoneId]);

  const deliveryFeeUSD = (deliveryType === 'delivery' && activeDeliveryZone) ? activeDeliveryZone.priceUSD : 0;
  
  // Dynamic coupon discount calculation
  const couponDiscountUSD = useMemo(() => {
    if (!appliedCoupon) return 0;
    if (appliedCoupon.minSpend && cartTotal < appliedCoupon.minSpend) return 0;
    
    let discount = 0;
    if (appliedCoupon.discountType === 'percentage') {
      discount = (cartTotal * appliedCoupon.discountValue) / 100;
      if (appliedCoupon.maxDiscount && discount > appliedCoupon.maxDiscount) {
        discount = appliedCoupon.maxDiscount;
      }
    } else {
      discount = appliedCoupon.discountValue;
    }
    return Math.min(discount, cartTotal);
  }, [appliedCoupon, cartTotal]);

  const subtotalAfterDiscountUSD = Math.max(0, cartTotal - couponDiscountUSD);
  const grandTotalUSD = qrTable ? subtotalAfterDiscountUSD : (subtotalAfterDiscountUSD + deliveryFeeUSD);

  // Delivery Minimum Order Rule calculations
  const minDeliveryOrderEnabled = settings?.minDeliveryOrderEnabled === true;
  const minDeliveryOrderAmount = Number(settings?.minDeliveryOrderAmount) || 0;
  const isDeliveryOrder = !qrTable && deliveryType === 'delivery';
  const isBelowDeliveryMinimum = isDeliveryOrder && minDeliveryOrderEnabled && cartTotal < minDeliveryOrderAmount;
  const deliveryMinimumDeficit = Math.max(0, minDeliveryOrderAmount - cartTotal);

  const handleApplyCoupon = (inputCode?: string) => {
    const raw = (inputCode !== undefined ? inputCode : couponCodeInput).trim().toUpperCase();
    if (!raw) {
      setCouponError('Ingresa un código de cupón');
      setCouponSuccess(null);
      return;
    }

    const found = (coupons || []).find(c => c.code.trim().toUpperCase() === raw);
    if (!found) {
      setCouponError(`El cupón "${raw}" no es válido o no existe`);
      setCouponSuccess(null);
      return;
    }

    if (found.status !== 'active') {
      setCouponError(`El cupón "${raw}" está temporalmente inactivo`);
      setCouponSuccess(null);
      return;
    }

    const now = Date.now();
    if (found.expiresAt && new Date(found.expiresAt).getTime() < now) {
      setCouponError(`El cupón "${raw}" ha expirado`);
      setCouponSuccess(null);
      return;
    }

    if (found.startsAt && new Date(found.startsAt).getTime() > now) {
      setCouponError(`El cupón "${raw}" aún no ha comenzado`);
      setCouponSuccess(null);
      return;
    }

    if (found.usageLimit && (found.usedCount || 0) >= found.usageLimit) {
      setCouponError(`El cupón "${raw}" ha alcanzado el límite máximo de usos`);
      setCouponSuccess(null);
      return;
    }

    const channel = qrTable ? 'dine-in' : 'delivery';
    if (found.applicableChannel && found.applicableChannel !== 'all' && found.applicableChannel !== channel) {
      setCouponError(`Este cupón solo es aplicable en pedidos de ${found.applicableChannel === 'delivery' ? 'Delivery' : 'Salón / Mesa'}`);
      setCouponSuccess(null);
      return;
    }

    if (found.minSpend && cartTotal < found.minSpend) {
      setCouponError(`Requiere un consumo mínimo de ${formatPrice(found.minSpend)} (tienes ${formatPrice(cartTotal)})`);
      setCouponSuccess(null);
      return;
    }

    setAppliedCoupon(found);
    setCouponError(null);
    setCouponSuccess(`¡Cupón "${found.code}" aplicado con éxito!`);
  };

  const handleRemoveCoupon = () => {
    setAppliedCoupon(null);
    setCouponError(null);
    setCouponSuccess(null);
    setCouponCodeInput('');
  };

  // Submit delivery or QR self-service order
  const submitOrder = async () => {
    if (isSubmitting || !isRestaurantOpen) return;

    // Check if QR mode is active
    if (qrTable) {
      if (settings?.qrOrderingEnabled === false) {
        setQrSubmitError('Los pedidos por QR están desactivados temporalmente por el restaurante.');
        return;
      }
      const trimmedDinerName = customerName.trim();
      if (!trimmedDinerName || cart.length === 0) return;

      setQrSubmitError(null);
      setIsSubmitting(true);
      try {
        const itemsCount = cart.reduce((sum, c) => sum + c.qty, 0);
        const roundTotalUSD = grandTotalUSD;

        let sessionToUseId = '';
        const existingSession = currentTableSession || activeSessions.find(s =>
          s.status === 'active' &&
          (
            s.tableId === qrTable.id ||
            (qrTable.number !== undefined && (s.tableNumber === qrTable.number || s.tableId === `table-${qrTable.number}`))
          )
        );
        if (existingSession) {
          sessionToUseId = existingSession.id;
        } else {
          // Create a new active session for the table
          const sessionDocRef = await addDoc(collection(db, 'sessions'), {
            tableId: qrTable.id,
            tableNumber: qrTable.number,
            startTime: new Date().toISOString(),
            status: 'active',
            subtotalAmount: cartTotal,
            totalAmount: roundTotalUSD,
            couponCode: appliedCoupon ? appliedCoupon.code : null,
            couponDiscountUSD: appliedCoupon ? couponDiscountUSD : 0,
            customerName: trimmedDinerName,
            accounts: [{ id: 'default', name: trimmedDinerName, status: 'active' }]
          });
          if (appliedCoupon) {
            try {
              await updateDoc(doc(db, 'coupons', appliedCoupon.id), {
                usedCount: (appliedCoupon.usedCount || 0) + 1
              });
            } catch (err) {
              console.error('Error updating coupon usage in QR:', err);
            }
          }
          await updateDoc(doc(db, 'tables', qrTable.id), { status: 'occupied' });
          sessionToUseId = sessionDocRef.id;

          // Log table opening by client via QR
          await logAction('order', trimmedDinerName, 'Abrió mesa por QR', `${formatTableLabel(qrTable.number)} iniciada por el comensal`);
        }

        // Add the order items to the session's default account
        const ordersRef = collection(db, 'sessions', sessionToUseId, 'accounts', 'default', 'orders');
        const batchId = Date.now().toString();
        const isDirectPrint = (settings as any)?.kitchenMode === 'direct_print';
        const initialStatus = isDirectPrint ? 'ready' : 'pending';

        for (const entry of cart) {
          const itemPrice = getCartEntryPrice(entry);
          const displayItemName = entry.selectedVariant
            ? `${entry.item.name} (${entry.selectedVariant.name})`
            : entry.item.name;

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
                { source: 'Portal QR', sessionId: sessionToUseId, itemName: entry.item.name }
              );
              deductedNow = true;
            } catch (invErr) {
              console.warn('QR direct print inventory deduction warning:', invErr);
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
            excludedIngredientIds: entry.excludedIngredientIds || [],
            extras: entry.selectedExtras || [],
            customOptions: entry.selectedCustomOptions || [],
            batchId,
            tableName: formatTableLabel(qrTable.number, { uppercase: true }),
            customerName: trimmedDinerName
          });
        }

        // Keep existing QR session totals synced when adding more rounds
        if (existingSession) {
          const prevSubtotal = Number((existingSession as any).subtotalAmount ?? existingSession.totalAmount ?? 0);
          const prevDiscount = Number(existingSession.couponDiscountUSD || 0);
          const prevTotal = Number(existingSession.totalAmount || 0);

          const sessionUpdates: Record<string, any> = {
            subtotalAmount: prevSubtotal + cartTotal,
            totalAmount: prevTotal + roundTotalUSD
          };

          if (appliedCoupon && couponDiscountUSD > 0) {
            sessionUpdates.couponCode = existingSession.couponCode || appliedCoupon.code;
            sessionUpdates.couponDiscountUSD = prevDiscount + couponDiscountUSD;
            try {
              await updateDoc(doc(db, 'coupons', appliedCoupon.id), {
                usedCount: (appliedCoupon.usedCount || 0) + 1
              });
            } catch (err) {
              console.error('Error updating coupon usage in QR round:', err);
            }
          }

          await updateDoc(doc(db, 'sessions', sessionToUseId), sessionUpdates).catch(() => {});
        }

        // Log order sent by client via QR
        const itemNames = cart.map(c => `${c.qty}x ${c.item.name}`).join(', ');
        await logAction('order', trimmedDinerName, 'Pidió por QR', `${formatTableLabel(qrTable.number)}: ${itemNames}`);

        try {
          localStorage.setItem(`qr_customer_name_${qrTable.id}`, trimmedDinerName);
        } catch {
          // ignore storage errors
        }

        // Clear cart, coupon & ordering wizard; keep diner in the open table menu
        setCart([]);
        setAppliedCoupon(null);
        setCouponCodeInput('');
        setCouponSuccess(null);
        setCouponError(null);
        setIsOrdering(false);
        setIsCartOpen(false);

        setQrOrderFeedback({
          itemsCount,
          roundTotalUSD,
          customerName: trimmedDinerName,
          timestamp: new Date().toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit' })
        });
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } catch (err) {
        console.error(err);
        setQrSubmitError('No se pudo enviar el pedido a cocina. Verifica tu conexión e intenta nuevamente.');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    const isDelivery = deliveryType === 'delivery';
    if (isDelivery && minDeliveryOrderEnabled && cartTotal < minDeliveryOrderAmount) {
      alert(`El monto mínimo de productos para delivery es de ${formatPrice(minDeliveryOrderAmount)} ${activeCurrency}. Tu subtotal actual es de ${formatPrice(cartTotal)} ${activeCurrency}.`);
      return;
    }
    if (!customerName.trim() || !customerPhone.trim() || (isDelivery && !customerAddress.trim()) || cart.length === 0) return;

    if (paymentRequiresProof) {
      if (!paymentReference.trim()) {
        alert('Por favor, ingresa el número de referencia del pago.');
        return;
      }
      if (!paymentReceiptImage) {
        alert('Es obligatorio adjuntar la foto/captura del comprobante de pago.');
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const orderItemsForVoucher = cart.map(c => ({
        name: c.item.name,
        qty: c.qty,
        price: getCartEntryPrice(c),
        extras: c.selectedExtras || [],
        customOptions: (c.selectedCustomOptions || []).map(co => ({ groupName: co.groupName, name: co.name }))
      }));

      const isCopPayment = isCopMethodSelected;
      const totalAmountCOP = Math.round(toCOP(grandTotalUSD));
      const recAccObj = findAccountsForMethod(activeFinanceAccounts, paymentMethod, selectedClientMethodObj)[0] || null;
      const isCashOrder = isCashUSDMethod;
      const computedChangeUSD = isCashOrder ? Math.max(0, (cashReceivedUSD || grandTotalUSD) - grandTotalUSD) : 0;

      // 1. Create delivery session with paymentStatus = 'pending_validation'
      const sessionDocRef = await addDoc(collection(db, 'sessions'), {
        tableId: 'delivery-' + Date.now(),
        startTime: new Date().toISOString(),
        status: 'active',
        type: 'delivery',
        deliveryType,
        deliveryZoneId: isDelivery ? (activeDeliveryZone?.id || '') : '',
        deliveryZoneName: isDelivery ? (activeDeliveryZone?.name || '') : '',
        deliveryFee: deliveryFeeUSD,
        deliveryReference: isDelivery ? deliveryReference.trim() : '',
        orderNumber: Math.floor(1000 + Math.random() * 9000),
        whatsappLocation: isDelivery ? whatsappLocation : '',
        customerName,
        customerPhone,
        customerAddress: isDelivery ? customerAddress : 'Retiro en Local (Pick Up)',
        paymentStatus: 'pending_validation',
        paymentMethod,
        paymentReference: isCashOrder
          ? (cashReceivedUSD ? `EFECTIVO (${formatPrice(cashReceivedUSD)})` : 'EFECTIVO')
          : (isCopPayment && !copRequiresReference
              ? (paymentReference.trim() || `PESOS COP (${formatCOP(totalAmountCOP)})`)
              : paymentReference.trim()),
        paymentReceiptImage: paymentRequiresProof ? paymentReceiptImage : null,
        cashReceivedUSD: isCashOrder ? (cashReceivedUSD || grandTotalUSD) : null,
        changeGivenUSD: computedChangeUSD,
        changeGivenBs: computedChangeUSD * currentRateBs,
        changeGivenCOP: Math.round(computedChangeUSD * copRate),
        changeCurrency: isCashOrder ? changeCurrency : null,
        changeMethod: isCashOrder ? changeMethod : null,
        vueltoPagoMovilDetails: (isCashOrder && (changeMethod === 'pago_movil_vuelto' || changeMethod === 'transferencia_vuelto' || changeMethod === 'custom_vuelto')) ? {
          phone: vueltoPhone,
          bank: vueltoBank,
          idNumber: vueltoIdNumber,
          reference: vueltoRef
        } : null,
        ...(isCopPayment ? {
          paymentCurrency: 'COP',
          amountCOP: totalAmountCOP,
          copRateUsed: copRate
        } : {}),
        pendingPayment: isCashOrder ? {
          method: paymentMethod,
          reference: cashReceivedUSD ? `EFECTIVO (${formatPrice(cashReceivedUSD)})` : 'EFECTIVO',
          receiptImage: null,
          totalUSD: grandTotalUSD,
          ...(recAccObj ? { receivedFinanceAccountId: recAccObj.id, receivedFinanceAccountName: recAccObj.name } : {}),
          cashReceivedUSD: cashReceivedUSD || grandTotalUSD,
          changeGivenUSD: computedChangeUSD,
          changeGivenBs: computedChangeUSD * currentRateBs,
          changeGivenCOP: Math.round(computedChangeUSD * copRate),
          changeCurrency,
          changeMethod,
          ...(changePaymentMethodId ? { changePaymentMethodId, changePaymentMethodName } : {}),
          vueltoPagoMovilDetails: (changeMethod === 'pago_movil_vuelto' || changeMethod === 'transferencia_vuelto' || changeMethod === 'custom_vuelto') ? {
            phone: vueltoPhone,
            bank: vueltoBank,
            idNumber: vueltoIdNumber,
            reference: vueltoRef
          } : null,
          currency: activeCurrency
        } : {
          method: paymentMethod,
          reference: isCopPayment && !copRequiresReference
            ? (paymentReference.trim() || `PESOS COP (${formatCOP(totalAmountCOP)})`)
            : paymentReference.trim(),
          receiptImage: paymentRequiresProof ? paymentReceiptImage : null,
          totalUSD: grandTotalUSD,
          ...(recAccObj ? { receivedFinanceAccountId: recAccObj.id, receivedFinanceAccountName: recAccObj.name } : {}),
          currency: isCopPayment ? 'COP' : activeCurrency,
          ...(isCopPayment ? { amountCOP: totalAmountCOP, copRateUsed: copRate } : {})
        },
        couponCode: appliedCoupon ? appliedCoupon.code : null,
        couponDiscountUSD: appliedCoupon ? couponDiscountUSD : 0,
        subtotalAmount: cartTotal,
        totalAmount: grandTotalUSD
      });

      if (appliedCoupon) {
        try {
          await updateDoc(doc(db, 'coupons', appliedCoupon.id), {
            usedCount: (appliedCoupon.usedCount || 0) + 1
          });
        } catch (couponErr) {
          console.error('Error updating coupon usage:', couponErr);
        }
      }

      // 2. Create order items with status = 'pending_payment_validation'
      const accountId = 'default';
      const ordersRef = collection(db, 'sessions', sessionDocRef.id, 'accounts', accountId, 'orders');
      const batchId = Date.now().toString();

      for (const entry of cart) {
        const itemPrice = getCartEntryPrice(entry);
        const displayItemName = entry.selectedVariant
          ? `${entry.item.name} (${entry.selectedVariant.name})`
          : entry.item.name;
        await addDoc(ordersRef, {
          menuItemId: entry.item.id,
          itemName: displayItemName,
          rawItemName: entry.item.name,
          variantId: entry.selectedVariant?.id || null,
          variantName: entry.selectedVariant?.name || null,
          variantPrice: entry.selectedVariant?.price || null,
          price: itemPrice,
          quantity: entry.qty,
          status: 'pending_payment_validation', // Does not show up on KDS until Cashier validates
          timestamp: new Date().toISOString(),
          note: entry.note || '',
          excludedIngredientIds: entry.excludedIngredientIds || [],
          extras: entry.selectedExtras || [],
          customOptions: entry.selectedCustomOptions || [],
          batchId,
          tableName: deliveryType === 'delivery' ? 'Delivery' : 'Retiro en Local',
          customerName: customerName
        });
      }

      // Log delivery/pickup order creation
      const deliveryItemNames = cart.map(c => {
        const base = c.selectedVariant ? `${c.item.name} (${c.selectedVariant.name})` : c.item.name;
        const customStr = c.selectedCustomOptions && c.selectedCustomOptions.length > 0
          ? ` [${c.selectedCustomOptions.map(co => co.name).join(', ')}]`
          : '';
        return `${c.qty}x ${base}${customStr}`;
      }).join(', ');
      await logAction('order', customerName, `Pidió ${deliveryType === 'delivery' ? 'Delivery' : 'Pick Up'}`, `${deliveryItemNames} | Total: ${formatPrice(grandTotalUSD)} ${activeCurrency}`);

      // Save the voucher data for the success receipt screen
      setSubmittedVoucher({
        id: sessionDocRef.id,
        customerName,
        customerPhone,
        deliveryType,
        customerAddress: isDelivery ? customerAddress : 'Retiro en Local (Pick Up)',
        whatsappLocation: isDelivery ? whatsappLocation : '',
        deliveryZoneName: isDelivery ? (activeDeliveryZone?.name || '') : '',
        deliveryFee: deliveryFeeUSD,
        deliveryReference: isDelivery ? deliveryReference.trim() : '',
        paymentMethod,
        paymentCurrency: isCopPayment ? 'COP' : activeCurrency,
        amountCOP: isCopPayment ? totalAmountCOP : undefined,
        copRateUsed: isCopPayment ? copRate : undefined,
        paymentReference: isCashOrder
          ? ''
          : (isCopPayment && !copRequiresReference
              ? (paymentReference.trim() || `PESOS COP (${formatCOP(totalAmountCOP)})`)
              : paymentReference.trim()),
        paymentReceiptImage: paymentRequiresProof ? paymentReceiptImage : null,
        items: orderItemsForVoucher,
        subtotalAmount: cartTotal,
        totalAmount: grandTotalUSD,
        ...(isCashOrder && cashReceivedUSD > grandTotalUSD ? {
          cashReceivedUSD,
          changeGivenUSD: Math.max(0, cashReceivedUSD - grandTotalUSD),
          changeGivenBs: Math.max(0, cashReceivedUSD - grandTotalUSD) * currentRateBs,
          changeGivenCOP: Math.round(Math.max(0, cashReceivedUSD - grandTotalUSD) * copRate),
          changeCurrency,
          changeMethod
        } : {}),
        timestamp: new Date().toLocaleString()
      });

      // Clear cart & checkout flow inputs
      setCart([]);
      setPaymentReceiptImage(null);
      setCashReceivedUSD(0);
      setChangeCurrency('USD');
      setChangeMethod('efectivo_usd');
      setVueltoPhone('');
      setVueltoIdNumber('');
      setVueltoRef('');
      setChangePaymentMethodId('');
      setChangePaymentMethodName('');
      setIsOrdering(false);
      setIsCartOpen(false);

      // Save tracking details locally
      localStorage.setItem('tracked_delivery_session_id', sessionDocRef.id);
      setTrackedSessionId(sessionDocRef.id);

    } catch (err) {
      console.error(err);
      alert('Error al enviar el pedido. Intente nuevamente.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Staff Login handlers (Authoritative Server Auth with Anti-Brute-Force Shield)
  const handlePinClick = (num: string) => {
    if (pin.length < 6) {
      setPin(prev => prev + num);
      setLoginError('');
    }
  };

  const handlePinDelete = () => {
    setPin(prev => prev.slice(0, -1));
    setLoginError('');
  };

  const checkLockoutStatus = async () => {
    try {
      const res = await fetch('/api/auth/status');
      if (res.ok) {
        const data = await res.json();
        if (data.isLocked) {
          setLockoutInfo({
            isLocked: true,
            remainingMinutes: data.remainingMinutes,
            remainingSeconds: data.remainingSeconds
          });
        } else {
          setLockoutInfo(null);
          setAttemptsRemaining(data.attemptsRemaining);
        }
      }
    } catch {}
  };

  const handleVerifyStaffEmail = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setLoginError('');

    const cleanEmail = staffEmail.trim();
    if (!cleanEmail) {
      setLoginError('Por favor ingresa tu correo electrónico.');
      return;
    }

    setIsLoggingIn(true);

    try {
      const res = await verifyStaffEmail(cleanEmail);
      if (!res.exists) {
        setLoginError(res.error || 'No se encontró ninguna cuenta registrada con este correo.');
        setIsLoggingIn(false);
        return;
      }

      setStaffVerifiedAccount({
        name: res.name,
        role: res.role
      });
      setStaffAuthStep(2);
      setPin('');
      setLoginError('');
    } catch (err) {
      console.error('Email verification error:', err);
      setLoginError('Error al verificar el correo electrónico.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleStaffLogin = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setLoginError('');

    const cleanEmail = staffEmail.trim();
    const cleanPin = pin.trim();

    if (!cleanEmail) {
      setLoginError('Por favor ingresa tu correo electrónico.');
      return;
    }

    if (!cleanPin || cleanPin.length < 4) {
      setLoginError('Por favor ingresa tu PIN de acceso (mínimo 4 dígitos).');
      return;
    }

    setIsLoggingIn(true);

    try {
      const res = await loginStaff(cleanEmail, cleanPin);

      if (res.isLocked) {
        setLockoutInfo({
          isLocked: true,
          remainingMinutes: res.remainingMinutes || 15,
          remainingSeconds: (res.remainingMinutes || 15) * 60
        });
        setLoginError(res.error || 'Acceso bloqueado por seguridad.');
        setIsLoggingIn(false);
        return;
      }

      if (!res.success) {
        setLoginError(res.error || 'Credenciales inválidas. Verifica tu correo y PIN.');
        if (typeof res.attemptsRemaining === 'number') {
          setAttemptsRemaining(res.attemptsRemaining);
        }
        setIsLoggingIn(false);
        return;
      }

      // Login Successful!
      setIsStaffLoginOpen(false);
      window.dispatchEvent(new Event('storage'));
      window.location.reload();
    } catch (err: any) {
      console.error('Error during staff login:', err);
      setLoginError('Error al procesar el inicio de sesión.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  // Get tracker UI step index
  const getTrackerStep = () => {
    if (!trackedSession) return 0;
    
    // Status is complete / closed
    if (trackedSession.status === 'closed' || trackedSession.status === 'completed') {
      return 4; // Delivered
    }

    // Payment validation pending
    if (trackedSession.paymentStatus === 'pending_validation' || trackedSession.paymentStatus === 'pending_credit_approval') {
      return 1; // Payment verification
    }

    // Payment validated: evaluate order items from kitchen
    if (trackedSession.paymentStatus === 'validated') {
      if (trackedOrders.length > 0) {
        const allReadyOrDelivered = trackedOrders.every(o => o.status === 'ready' || o.status === 'delivered');
        if (allReadyOrDelivered) {
          return 3; // Ready for pickup / delivery
        }
      }
      return 2; // In preparation
    }

    return 1; // Default
  };

  const renderHorizontalCard = (item: MenuItem, badgeText?: string, badgeColor = "bg-amber-400 text-slate-900", cardKey?: string) => {
    const countInCart = cart.filter(c => c.item.id === item.id).reduce((s, c) => s + c.qty, 0);
    const { isAvailable, timingLabel } = getMenuItemAvailability(item);
    const stockAlert = getMenuItemStockAlert(item, ingredients);
    const isOutOfStock = stockAlert.status === 'out_of_stock';
    const canOrder = isAvailable && isRestaurantOpen && !isOutOfStock && (qrTable === null || settings?.qrOrderingEnabled !== false);
    const priceSummary = getMenuItemPriceSummary(item);
    const isArmable = Boolean(item.isCustomizable && item.customGroups && item.customGroups.length > 0);
    const hasChoices = (item.variants && item.variants.length > 0) || (item.extras && item.extras.length > 0) || isArmable;

    return (
      <div 
        key={cardKey || item.id}
        onClick={() => { if (!isOutOfStock) openItemDetail(item); }}
        className="w-44 xs:w-48 sm:w-64 bg-white dark:bg-[#121826] rounded-2xl sm:rounded-[24px] border border-slate-100/90 dark:border-slate-800 overflow-hidden shrink-0 snap-start shadow-2xs hover:shadow-md transition-all group cursor-pointer flex flex-col justify-between"
      >
        <div className="aspect-[16/10] bg-slate-100 dark:bg-slate-800 relative overflow-hidden">
          <img 
            src={resolveMenuItemImage(item)} 
            alt={item.name} 
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" 
          />
          
          <div className="absolute top-2 left-2 sm:top-3 sm:left-3 flex flex-wrap gap-1 z-10">
            <span className="bg-white/95 dark:bg-slate-900/90 dark:text-slate-100 backdrop-blur-md text-slate-900 text-[9px] sm:text-[10px] font-black px-2 py-0.5 rounded-full uppercase tracking-wider shadow-2xs">
              {item.category}
            </span>
            {isArmable && (
              <span className="bg-emerald-500 text-white text-[8px] sm:text-[10px] font-black px-1.5 sm:px-2 py-0.5 rounded-full uppercase tracking-wider shadow-2xs">
                🛠️ Armable
              </span>
            )}
            {badgeText && (
              <span className={`${badgeColor} text-[8px] sm:text-[10px] font-black px-1.5 sm:px-2 py-0.5 rounded-full uppercase tracking-wider shadow-2xs`}>
                {badgeText}
              </span>
            )}
          </div>

          {countInCart > 0 && (
            <span 
              style={{ backgroundColor: brandColor, color: '#ffffff' }}
              className="absolute top-2 right-2 text-[10px] sm:text-xs font-black w-6 h-6 sm:w-7 sm:h-7 rounded-full flex items-center justify-center shadow-md animate-bounce z-10"
            >
              {countInCart}
            </span>
          )}

          {isOutOfStock && (
            <div className="absolute inset-0 bg-rose-950/60 backdrop-blur-[1.5px] flex items-center justify-center z-20">
              <span className="bg-white text-rose-600 px-2 py-0.5 text-[9px] sm:text-[10px] font-black rounded-lg shadow-md uppercase">
                Agotado
              </span>
            </div>
          )}
        </div>

        <div className="p-2.5 sm:p-4 flex-1 flex flex-col justify-between">
          <div>
            <h4 className="font-bold text-xs sm:text-base text-slate-900 dark:text-slate-100 truncate group-hover:text-amber-500 transition-colors">
              {item.name}
            </h4>
            
            <div className="flex items-center gap-1 text-[9px] sm:text-[10px] font-medium text-slate-500 dark:text-slate-400 mt-1 truncate">
              <span className="flex items-center gap-0.5 text-emerald-600 font-bold">
                <Zap size={10} className="fill-amber-400 text-amber-500 shrink-0" /> {(item as any).prepTimeMinutes ? `${(item as any).prepTimeMinutes}m` : '20 min'}
              </span>
              <span>•</span>
              {priceSummary.hasVariants ? (
                <span className="truncate font-bold text-indigo-600 dark:text-indigo-400">📏 {item.variants!.length} opciones</span>
              ) : (
                <span className="truncate">🛵 {formatPrice(deliveryZones[0]?.priceUSD ?? 1.5)}</span>
              )}
            </div>
          </div>

          <div className="mt-2 sm:mt-3 flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800/80">
            <div>
              <span className="block font-black text-xs sm:text-sm text-black dark:text-white leading-tight">
                {priceSummary.hasPriceRange ? `Desde ${formatPrice(priceSummary.minPrice)}` : formatPrice(priceSummary.displayPrice)}
              </span>
              <span className="block text-[9px] text-slate-400 font-medium">
                {formatBs(toBolivares(priceSummary.displayPrice))}
              </span>
            </div>

            <div className="flex items-center gap-1">
              <button 
                type="button"
                onClick={(e) => handleShareDish(item, e)}
                title="Compartir"
                className={`p-1.5 rounded-lg text-xs font-bold flex items-center gap-1 transition-all active:scale-95 cursor-pointer shrink-0 ${
                  copiedDishId === item.id 
                    ? 'bg-emerald-500 text-white' 
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200'
                }`}
              >
                {copiedDishId === item.id ? <Check size={12} /> : <Share2 size={12} />}
              </button>

              <button 
                disabled={!canOrder}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!canOrder) return;
                  if (hasChoices) {
                    openItemDetail(item);
                  } else {
                    addToCart(item);
                  }
                }}
                style={canOrder ? { backgroundColor: brandColor, color: '#ffffff' } : undefined}
                className={`px-2 sm:px-3 py-1 sm:py-1.5 rounded-lg text-[10px] sm:text-xs font-bold transition-all flex items-center gap-1 ${
                  !canOrder
                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-not-allowed'
                    : 'text-white hover:scale-105 active:scale-95 shadow-xs opacity-95 hover:opacity-100'
                }`}
              >
                <ShoppingBag size={12} />
                <span className="hidden xs:inline">{(item.variants && item.variants.length > 0) || isArmable ? 'Elegir' : 'Agregar'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderVerticalDishCard = (item: MenuItem, cardKey?: string) => {
    const countInCart = cart.filter(c => c.item.id === item.id).reduce((s, c) => s + c.qty, 0);
    const { isAvailable, timingLabel } = getMenuItemAvailability(item);
    const stockAlert = getMenuItemStockAlert(item, ingredients);
    const isOutOfStock = stockAlert.status === 'out_of_stock';
    const canOrder = isAvailable && isRestaurantOpen && !isOutOfStock && (qrTable === null || settings?.qrOrderingEnabled !== false);
    const priceSummary = getMenuItemPriceSummary(item);
    const isArmable = Boolean(item.isCustomizable && item.customGroups && item.customGroups.length > 0);
    const hasChoices = (item.variants && item.variants.length > 0) || (item.extras && item.extras.length > 0) || isArmable;

    return (
      <div 
        key={cardKey || item.id}
        onClick={() => { if (!isOutOfStock) openItemDetail(item); }}
        className={`bg-white dark:bg-[#121826] rounded-2xl sm:rounded-[24px] border border-slate-100 dark:border-slate-800/80 overflow-hidden flex flex-col hover:shadow-lg hover:-translate-y-0.5 transition-all group cursor-pointer ${
          (!isAvailable || !isRestaurantOpen || isOutOfStock) ? 'opacity-85' : ''
        }`}
      >
        <div className="aspect-[16/11] bg-slate-50 dark:bg-slate-800 overflow-hidden relative">
          <img 
            src={resolveMenuItemImage(item)} 
            alt={item.name} 
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" 
          />
          
          <div className="absolute top-2 left-2 sm:top-3 sm:left-3 flex flex-wrap gap-1 z-10">
            <span className="bg-white/95 dark:bg-slate-900/90 dark:text-slate-100 backdrop-blur-md text-black text-[9px] sm:text-[10px] font-black px-2 py-0.5 rounded-full uppercase tracking-wider shadow-2xs">
              {item.category}
            </span>
            {isArmable && (
              <span className="bg-emerald-500 text-white text-[8px] sm:text-[10px] font-black px-1.5 sm:px-2 py-0.5 rounded-full uppercase tracking-wider shadow-2xs">
                🛠️ Armable
              </span>
            )}
          </div>

          {item.alerts && item.alerts.length > 0 && (
            <div className="absolute bottom-2 left-2 right-2 flex flex-wrap gap-1 z-10">
              {item.alerts.map(tagId => (
                <span key={tagId} className="px-1.5 py-0.5 bg-black/85 backdrop-blur text-white text-[8px] sm:text-[9px] font-extrabold rounded-md uppercase tracking-wider shadow-2xs">
                  {tagId}
                </span>
              ))}
            </div>
          )}

          {!isAvailable && (
            <span className="absolute bottom-2 left-2 right-2 bg-rose-600/95 backdrop-blur-md text-white text-[8px] sm:text-[10px] font-bold px-2 py-0.5 rounded-lg uppercase tracking-wider shadow-2xs text-center z-20 truncate">
              ⏳ {timingLabel || 'No disponible'}
            </span>
          )}

          {isOutOfStock && (
            <div className="absolute inset-0 bg-rose-950/60 backdrop-blur-[1.5px] flex items-center justify-center z-20">
              <span className="bg-white px-2.5 py-1 text-[10px] sm:text-xs font-black text-rose-600 rounded-lg shadow-md tracking-wider uppercase">
                Agotado 🚫
              </span>
            </div>
          )}

          {countInCart > 0 && (
            <span 
              style={{ backgroundColor: brandColor, color: '#ffffff' }}
              className="absolute top-2 right-2 text-[10px] sm:text-xs font-black w-6 h-6 sm:w-7 sm:h-7 rounded-full flex items-center justify-center shadow-md animate-bounce z-10"
            >
              {countInCart}
            </span>
          )}
        </div>

        <div className="p-2.5 sm:p-4 flex-1 flex flex-col justify-between">
          <div>
            {stockAlert.status !== 'available' && (
              <span className={`text-[8px] sm:text-[10px] font-extrabold uppercase tracking-wider mb-0.5 block ${
                isOutOfStock ? 'text-rose-500' : 'text-amber-500'
              }`}>
                ● {stockAlert.text}
              </span>
            )}

            <h4 className="font-bold text-xs sm:text-base text-slate-900 dark:text-white line-clamp-1 group-hover:text-amber-500 transition-colors">
              {item.name}
            </h4>
            {priceSummary.hasVariants ? (
              <p className="text-[10px] sm:text-xs font-bold text-indigo-600 dark:text-indigo-400 mt-0.5 truncate">
                📏 {item.variants!.length} opciones disponibles
              </p>
            ) : (
              <p className="text-[10px] sm:text-xs text-slate-400 dark:text-slate-400 mt-0.5 line-clamp-1 sm:line-clamp-2">
                {item.description || 'Exquisita preparación con ingredientes frescos.'}
              </p>
            )}
          </div>

          <div className="mt-2.5 sm:mt-4 flex flex-col gap-2 pt-2 sm:pt-3 border-t border-slate-100 dark:border-slate-800/80 min-w-0">
            <div className="min-w-0">
              <span className="block font-black text-xs sm:text-base text-black dark:text-white leading-tight truncate">
                {priceSummary.hasPriceRange ? `Desde ${formatPrice(priceSummary.minPrice)}` : formatPrice(priceSummary.displayPrice)}
              </span>
              <span className="block text-[9px] sm:text-[10px] text-slate-400 font-medium truncate">
                {formatBs(toBolivares(priceSummary.displayPrice))}
              </span>
            </div>

            <div className="flex items-center gap-1.5 min-w-0">
              <button 
                type="button"
                onClick={(e) => handleShareDish(item, e)}
                title="Compartir"
                aria-label="Compartir plato"
                className={`p-1.5 sm:p-2 rounded-lg sm:rounded-xl text-[10px] sm:text-xs font-bold flex items-center justify-center transition-all active:scale-95 cursor-pointer shrink-0 ${
                  copiedDishId === item.id 
                    ? 'bg-emerald-500 text-white shadow-xs' 
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200'
                }`}
              >
                {copiedDishId === item.id ? <Check size={13} /> : <Share2 size={13} />}
              </button>

              <button 
                disabled={!canOrder}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!canOrder) return;
                  if (hasChoices) {
                    openItemDetail(item);
                  } else {
                    addToCart(item);
                  }
                }}
                style={canOrder ? { backgroundColor: brandColor, color: '#ffffff' } : undefined}
                className={`flex-1 min-w-0 px-2 sm:px-3 py-1.5 sm:py-2 rounded-lg sm:rounded-xl text-[10px] sm:text-xs font-bold transition-all flex items-center justify-center gap-1 ${
                  !canOrder
                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-not-allowed'
                    : 'text-white hover:opacity-95 active:scale-95 shadow-xs'
                }`}
              >
                <ShoppingBag size={12} className="shrink-0 sm:w-3.5 sm:h-3.5" />
                <span className="truncate">{!isRestaurantOpen ? 'Cerrado' : isOutOfStock ? 'Agotado' : !isAvailable ? 'Inactivo' : ((item.variants && item.variants.length > 0) || isArmable ? 'Elegir' : 'Agregar')}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const clientBgClass = isDarkClient 
    ? 'bg-[#090D16] text-slate-100' 
    : bgTheme === 'warm_silk' 
      ? 'bg-[#FAF7F2] text-slate-900' 
      : bgTheme === 'pure_white' 
        ? 'bg-[#FFFFFF] text-slate-900' 
        : 'bg-[#F8F9FA] text-slate-900';

  const hasInlineView = !!(
    submittedVoucher ||
    qrPreBillData ||
    sharingItem ||
    isStaffLoginOpen ||
    isOrdering ||
    isCartOpen ||
    (isTrackerDrawerOpen && trackedSession) ||
    selectedItem
  );

  return (
    <div className={`min-h-screen font-sans pb-16 transition-colors ${clientBgClass}`}>
      {/* TOP HEADER: Dynamic color according to theme (Brand Color, Minimalist White, or Dark Mode) */}
      <div 
        style={sidebarTheme === 'brand' ? { backgroundColor: brandColor } : undefined}
        className={`pt-4 pb-4 px-4 sm:px-6 shadow-sm rounded-b-[28px] mb-6 transition-colors border-b ${
          sidebarTheme === 'brand'
            ? 'text-white border-black/10 shadow-md'
            : isDarkClient 
              ? 'bg-[#121826] border-slate-800 text-white' 
              : 'bg-white border-slate-200/90 text-slate-900 shadow-xs'
        }`}
      >
        <div className="max-w-4xl mx-auto space-y-3">
          {/* Header Top Row: Logo/Name + Tracker & Staff Access */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              {settings?.logoUrl ? (
                <img 
                  src={settings.logoUrl} 
                  alt={settings?.restaurantName || "Bistro"} 
                  className={`w-9 h-9 rounded-xl object-cover shrink-0 shadow-2xs ${
                    sidebarTheme === 'brand' ? 'border border-white/30' : isDarkClient ? 'border border-slate-700' : 'border border-slate-200'
                  }`}
                />
              ) : (
                <div 
                  style={sidebarTheme !== 'brand' ? { backgroundColor: brandColor } : undefined}
                  className={`w-9 h-9 rounded-xl flex items-center justify-center font-black shadow-2xs shrink-0 text-sm ${
                    sidebarTheme === 'brand' ? 'bg-white/20 text-white border border-white/20' : 'text-white'
                  }`}
                >
                  {settings?.restaurantName ? settings.restaurantName.charAt(0).toUpperCase() : 'B'}
                </div>
              )}
              <div className="min-w-0 leading-tight">
                <h1 className={`text-sm sm:text-base font-black truncate tracking-tight ${
                  sidebarTheme === 'brand' ? 'text-white' : isDarkClient ? 'text-white' : 'text-slate-900'
                }`}>
                  {settings?.restaurantName || "Q' Sandwich"}
                </h1>
                <span className={`text-[10px] font-bold uppercase tracking-wider block ${
                  sidebarTheme === 'brand' ? 'text-white/80' : isDarkClient ? 'text-slate-400' : 'text-slate-500'
                }`}>
                  {qrTable ? `${formatTableLabel(qrTable.number)} • Auto-servicio` : (settings?.slogan || 'Menú Digital & Pedidos')}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={() => setIsCartOpen(true)}
                  style={sidebarTheme !== 'brand' ? { backgroundColor: brandColor, color: '#ffffff' } : undefined}
                  className={`px-3 py-1.5 rounded-full text-xs font-black flex items-center gap-1.5 shadow-sm hover:opacity-95 active:scale-95 transition-all cursor-pointer ${
                    sidebarTheme === 'brand' ? 'bg-white text-slate-900 hover:bg-white/90' : 'text-white'
                  }`}
                >
                  <ShoppingBag size={13} />
                  <span>{cart.reduce((sum, c) => sum + c.qty, 0)}</span>
                  <span className="hidden xs:inline">• {formatPrice(grandTotalUSD)}</span>
                </button>
              )}
              {trackedSessionId && (
                <button 
                  onClick={() => setIsTrackerDrawerOpen(true)}
                  style={sidebarTheme !== 'brand' ? { backgroundColor: brandColor, color: '#ffffff' } : undefined}
                  className={`px-3 py-1.5 rounded-full text-xs font-black flex items-center gap-1 shadow-sm hover:scale-105 active:scale-95 transition-all cursor-pointer ${
                    sidebarTheme === 'brand' ? 'bg-white text-slate-900 hover:bg-white/90' : 'text-white'
                  }`}
                >
                  <Navigation size={13} className="animate-pulse" />
                  <span>Tracker</span>
                </button>
              )}
              <button 
                onClick={() => {
                  setPin('');
                  setStaffEmail('');
                  setLoginError('');
                  checkLockoutStatus();
                  setIsStaffLoginOpen(true);
                }} 
                className={`w-9 h-9 rounded-full flex items-center justify-center transition-all cursor-pointer ${
                  sidebarTheme === 'brand' 
                    ? 'bg-white/20 hover:bg-white/30 text-white' 
                    : isDarkClient 
                      ? 'bg-slate-800 hover:bg-slate-700 text-slate-200' 
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                }`}
                title="Acceso Staff"
              >
                <KeyRound size={16} />
              </button>
            </div>
          </div>

          {/* Search Input + Map Button */}
          <div className="flex items-center gap-2 pt-1">
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
              <input 
                type="text" 
                placeholder="¿Qué se te antoja ordenar hoy?"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className={`w-full pl-10 pr-4 py-3 rounded-2xl outline-none text-sm font-medium shadow-sm transition-colors ${
                  sidebarTheme === 'brand'
                    ? 'bg-white text-slate-900 border border-white/20 placeholder:text-slate-400 focus:ring-2 focus:ring-white/50'
                    : isDarkClient 
                      ? 'bg-[#1b2438] text-white border border-slate-800 focus:border-slate-600 placeholder:text-slate-400' 
                      : 'bg-slate-50 text-slate-900 border border-slate-200 focus:ring-2 focus:ring-slate-300 placeholder:text-slate-400'
                }`}
              />
            </div>
            <button 
              type="button"
              onClick={() => setIsZonesModalOpen(true)}
              title="Zonas de envío y tarifas"
              aria-label="Zonas de envío"
              style={sidebarTheme !== 'brand' ? { color: brandColor } : undefined}
              className={`w-11 h-11 rounded-2xl flex items-center justify-center shadow-sm shrink-0 active:scale-95 transition-all cursor-pointer ${
                sidebarTheme === 'brand' 
                  ? 'bg-white/20 hover:bg-white/30 text-white border border-white/20' 
                  : isDarkClient 
                    ? 'bg-[#1b2438] hover:bg-slate-800 border border-slate-800' 
                    : 'bg-white hover:bg-slate-50 border border-slate-200'
              }`}
            >
              <MapPin size={20} />
            </button>
          </div>
        </div>
      </div>

      <main className="max-w-4xl mx-auto px-4 sm:px-6">
        {!hasInlineView && (
          <>
            {(cart.length > 0 || trackedSession) && (
              <div className="mb-6 grid grid-cols-1 sm:grid-cols-2 gap-3">
                {cart.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setIsCartOpen(true)}
                    style={{ backgroundColor: brandColor, color: '#ffffff' }}
                    className="w-full text-white p-4 rounded-2xl flex justify-between items-center shadow-sm hover:opacity-95 transition-all cursor-pointer"
                  >
                    <div className="flex items-center gap-3">
                      <div className="bg-white/25 text-white w-8 h-8 rounded-xl text-xs font-black flex items-center justify-center border border-white/20">
                        {cart.reduce((sum, c) => sum + c.qty, 0)}
                      </div>
                      <div className="text-left">
                        <span className="text-xs sm:text-sm font-black uppercase tracking-wider block leading-none">Ver Tu Carrito</span>
                        {!qrTable && deliveryType === 'delivery' && (
                          <span className="text-[10px] text-white/85 font-medium block mt-0.5">🛵 Envío ({formatPrice(deliveryFeeUSD)})</span>
                        )}
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="block font-black text-sm text-white">{formatPrice(grandTotalUSD)}</span>
                      <span className="block text-[10px] text-white/85 font-bold">{formatBs(toBolivares(grandTotalUSD))}</span>
                    </div>
                  </button>
                )}

                {trackedSession && (
                  <button
                    type="button"
                    onClick={() => setIsTrackerDrawerOpen(true)}
                    className="w-full bg-indigo-600 hover:bg-indigo-700 text-white p-4 rounded-2xl flex justify-between items-center shadow-sm transition-all cursor-pointer"
                  >
                    <div className="flex items-center gap-3">
                      <div className="bg-white/20 p-2 rounded-xl text-xs">
                        🛵
                      </div>
                      <div className="text-left">
                        <span className="block text-[10px] font-black uppercase tracking-wider text-indigo-200">Seguimiento en Vivo</span>
                        <span className="block text-sm font-bold text-white">Pedido #{trackedSession.id.slice(-6).toUpperCase()}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs bg-white/20 px-2.5 py-1 rounded-full font-bold">
                        {getTrackerStep() === 1 && 'Validando'}
                        {getTrackerStep() === 2 && 'Cocinando'}
                        {getTrackerStep() === 3 && 'Listo/Reparto'}
                        {getTrackerStep() >= 4 && 'Entregado'}
                      </span>
                      <ChevronRight size={16} className="text-white/80" />
                    </div>
                  </button>
                )}
              </div>
            )}
        {/* NON-BLOCKING QR ROUND SENT CONFIRMATION BANNER */}
        {qrTable && qrOrderFeedback && (
          <div className="mb-6 bg-emerald-50 border border-emerald-200 rounded-[24px] p-5 text-emerald-950 shadow-sm animate-fade-in">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                  <CheckCircle2 size={20} />
                </div>
                <div>
                  <h4 className="font-black text-sm text-emerald-950">
                    ¡Ronda enviada a cocina! ({qrOrderFeedback.timestamp})
                  </h4>
                  <p className="text-xs text-emerald-800 mt-0.5">
                    Enviamos <strong>{qrOrderFeedback.itemsCount} {qrOrderFeedback.itemsCount === 1 ? 'plato' : 'platos'}</strong> para <strong>{qrOrderFeedback.customerName}</strong> ({formatPrice(qrOrderFeedback.roundTotalUSD)}).
                  </p>
                  <p className="text-[11px] text-emerald-700 font-semibold mt-1">
                    Tu mesa {qrTable.number} sigue abierta: puedes seguir pidiendo más platos cuando quieras o pagar al finalizar con el mesero / caja.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setQrOrderFeedback(null)}
                className="p-1.5 rounded-xl text-emerald-700 hover:bg-emerald-100 transition-colors cursor-pointer"
                title="Cerrar aviso"
              >
                <X size={16} />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2 mt-4 pt-3 border-t border-emerald-200/70">
              <button
                type="button"
                onClick={() => {
                  const el = document.getElementById('full-menu-section');
                  if (el) el.scrollIntoView({ behavior: 'smooth' });
                }}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold transition-colors cursor-pointer"
              >
                Seguir Pidiendo
              </button>
              {activeTableOrders.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setQrPreBillData({
                      id: currentTableSession?.id || `MESA-${qrTable.number}`,
                      timestamp: currentTableSession?.startTime || Date.now(),
                      customerName: currentTableSession?.customerName || qrOrderFeedback.customerName || formatTableLabel(qrTable.number),
                      deliveryType: 'dinein',
                      tableName: formatTableLabel(qrTable.number),
                      items: activeTableOrders.map(o => ({
                        name: o.itemName || o.rawItemName || 'Producto',
                        qty: Number(o.quantity) || 1,
                        price: Number(o.price) || 0,
                        note: o.note || undefined,
                        customOptions: Array.isArray(o.customOptions)
                          ? o.customOptions.map((co: any) => ({ groupName: co.groupName, name: co.name }))
                          : undefined
                      })),
                      subtotalAmount: tableSubtotalUSD,
                      discountAmount: tableDiscountUSD > 0 ? tableDiscountUSD : undefined,
                      totalAmount: tableTotalUSD,
                      isPreBill: true
                    });
                  }}
                  className="px-3.5 py-2 rounded-xl bg-white hover:bg-emerald-100/60 text-emerald-900 border border-emerald-300 text-xs font-extrabold transition-colors cursor-pointer"
                >
                  🧾 Ver Pre-Cuenta de Mesa
                </button>
              )}
            </div>
          </div>
        )}

        {/* QR WELCOME OR DIGITAL MENU CATALOGUE ONLY BANNERS */}
        {qrTable && (
          settings?.qrOrderingEnabled === false ? (
            <div className="mb-6 bg-amber-50 border border-amber-200 rounded-[24px] p-5 flex items-start gap-4 text-amber-950 shadow-sm animate-fade-in">
              <span className="text-2xl mt-0.5">📋</span>
              <div>
                <h4 className="font-bold text-sm">Menú Digital Activo (Catálogo)</h4>
                <p className="text-xs text-amber-800 mt-1">
                  Puedes explorar nuestra carta digital con precios y descripciones. La opción de ordenar directamente desde tu celular mediante código QR está desactivada en este momento.
                </p>
                <p className="text-[10px] text-amber-700 mt-1 font-semibold uppercase tracking-wider">
                  ¡Por favor indica tu pedido a uno de nuestros meseros!
                </p>
              </div>
            </div>
          ) : (
            <div className="mb-6 bg-indigo-50 border border-indigo-200 rounded-[24px] p-5 flex items-start gap-4 text-indigo-950 shadow-sm animate-fade-in">
              <span className="text-2xl mt-0.5">⚡</span>
              <div>
                <h4 className="font-bold text-sm">¡Bienvenido a la {formatTableLabel(qrTable.number)}!</h4>
                <p className="text-xs text-indigo-800 mt-1">
                  Estás usando nuestro sistema de auto-servicio QR. Explora el menú, agrega tus platillos favoritos y envíalos por rondas a cocina sin perder tu cuenta abierta.
                </p>
              </div>
            </div>
          )
        )}

        {/* REAL-TIME DINE-IN ORDERS TRACKER FOR THE TABLE */}
        {qrTable && activeTableOrders.length > 0 && (
          <div className="mb-8 bg-white border border-slate-100 rounded-[32px] p-6 shadow-sm animate-fade-in">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4 pb-4 border-b border-slate-50">
              <div>
                <h3 className="font-bold text-base text-slate-900 flex items-center gap-2">
                  <span>🍽️</span> Tu Consumo en {formatTableLabel(qrTable.number)}
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">Sigue en tiempo real los platillos ordenados en esta mesa (cuenta abierta).</p>
              </div>
              <div className="flex items-center gap-4 ml-auto">
                <div className="text-right">
                  <span className="text-slate-400 font-bold block uppercase tracking-wider text-[9px]">Total Acumulado</span>
                  <span className="font-black text-lg text-black">
                    {formatPrice(tableTotalUSD)}
                  </span>
                  <span className="text-[10px] text-slate-400 font-bold block">
                    {formatBs(toBolivares(tableTotalUSD))}
                  </span>
                  {tableDiscountUSD > 0 && (
                    <span className="text-[9px] text-emerald-700 font-bold block">
                      Incluye desc. -{formatPrice(tableDiscountUSD)}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setQrPreBillData({
                      id: currentTableSession?.id || `MESA-${qrTable.number}`,
                      timestamp: currentTableSession?.startTime || Date.now(),
                      customerName: currentTableSession?.customerName || customerName.trim() || formatTableLabel(qrTable.number),
                      deliveryType: 'dinein',
                      tableName: formatTableLabel(qrTable.number),
                      items: activeTableOrders.map(o => ({
                        name: o.itemName || o.rawItemName || 'Producto',
                        qty: Number(o.quantity) || 1,
                        price: Number(o.price) || 0,
                        note: o.note || undefined,
                        customOptions: Array.isArray(o.customOptions)
                          ? o.customOptions.map((co: any) => ({ groupName: co.groupName, name: co.name }))
                          : undefined
                      })),
                      subtotalAmount: tableSubtotalUSD,
                      discountAmount: tableDiscountUSD > 0 ? tableDiscountUSD : undefined,
                      totalAmount: tableTotalUSD,
                      isPreBill: true
                    });
                  }}
                  className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold transition-colors cursor-pointer shrink-0 shadow-xs"
                >
                  🧾 Ver Pre-Cuenta
                </button>
              </div>
            </div>
            
            <div className="space-y-3 max-h-60 overflow-y-auto pr-1">
              {activeTableOrders.map((order, idx) => {
                let statusBadgeClass = 'bg-slate-50 text-slate-500 border-slate-100';
                let statusLabel = 'Recibido';
                if (order.status === 'preparing') {
                  statusBadgeClass = 'bg-amber-50 text-amber-700 border-amber-100';
                  statusLabel = '🍳 En Cocina';
                } else if (order.status === 'ready') {
                  statusBadgeClass = 'bg-green-50 text-green-700 border-green-100 animate-pulse';
                  statusLabel = '🔔 ¡Listo!';
                } else if (order.status === 'delivered') {
                  statusBadgeClass = 'bg-indigo-50 text-indigo-700 border-indigo-100';
                  statusLabel = '✅ Servido';
                }
                
                return (
                  <div key={order.id || idx} className="flex items-center justify-between p-3 bg-slate-50/60 rounded-2xl border border-slate-100/50 animate-fade-in">
                    <div className="flex items-center gap-3">
                      <span className="w-6 h-6 bg-slate-100 rounded-lg flex items-center justify-center font-black text-xs text-slate-800">
                        {order.quantity}x
                      </span>
                      <div>
                        <span className="font-bold text-xs text-slate-900 block">{order.itemName}</span>
                        {Array.isArray(order.customOptions) && order.customOptions.length > 0 && (
                          <span className="text-[10px] text-emerald-700 font-semibold block mt-0.5">
                            {order.customOptions.map((co: any) => `${co.groupName}: ${co.name}`).join(' · ')}
                          </span>
                        )}
                        {order.note && (
                          <span className="text-[10px] text-slate-400 block mt-0.5">Nota: {order.note}</span>
                        )}
                        {order.customerName && (
                          <span className="text-[9px] bg-slate-100 text-slate-600 font-semibold px-1.5 py-0.5 rounded mt-1 inline-block">
                            Para: {order.customerName}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-xs font-black text-slate-800">
                        {formatPrice((Number(order.price) || 0) * (Number(order.quantity) || 1))}
                      </span>
                      <span className={`text-[10px] font-black uppercase px-2.5 py-1 rounded-full border ${statusBadgeClass}`}>
                        {statusLabel}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {!isRestaurantOpen && (
          <div className="mb-6 bg-rose-50 border border-rose-200 rounded-[24px] p-5 flex items-start gap-4 text-rose-950 shadow-sm">
            <span className="text-2xl mt-0.5">🕒</span>
            <div>
              <h4 className="font-bold text-sm">Tienda Cerrada Temporalmente</h4>
              <p className="text-xs text-rose-800 mt-1">
                {restaurantCloseReason || 'La tienda online está cerrada en este momento fuera de su horario de trabajo.'}
              </p>
              <p className="text-[10px] text-rose-600 mt-1 font-semibold uppercase tracking-wider">
                Aún puedes ver el menú, pero los pedidos están inhabilitados en este momento.
              </p>
            </div>
          </div>
        )}

        {/* FLASH DEALS (DESCUENTOS POR TIEMPO LIMITADO) */}
        <FlashDealsBanner 
          flashDeals={flashDeals} 
          onSelectCategory={(cat) => setCategory(cat)} 
          onSearchItem={(q) => setSearchQuery(q)} 
        />

        {/* PROMOTIONS BANNER SECTION */}
        <PromotionsBanner onPromoClick={handlePromoClick} categories={categories} promotions={promotions} />

        {/* SECTION 3: DESCUBRE POR CATEGORÍAS MATCHING SCREENSHOT */}
        <section className="mb-8">
          <div className="flex items-center justify-between mb-3 px-1">
            <div>
              <h3 className="font-black text-lg text-slate-900 tracking-tight flex items-center gap-1.5">
                <span>Descubre</span>
              </h3>
              <p className="text-xs text-slate-400 font-medium">Explora por tus especialidades preferidas</p>
            </div>
          </div>

          {/* Category Chips Horizontal Scroll */}
          <div className="flex gap-2.5 overflow-x-auto pb-4 scrollbar-hide mb-4">
            {categories.map(cat => (
              <button 
                key={cat}
                onClick={() => setCategory(cat)}
                style={category === cat ? { backgroundColor: brandColor, color: '#ffffff' } : undefined}
                className={`px-4 py-2.5 rounded-2xl text-xs font-extrabold whitespace-nowrap transition-all flex items-center gap-2 shadow-2xs cursor-pointer ${
                  category === cat 
                    ? 'text-white shadow-md' 
                    : isDarkClient 
                      ? 'bg-[#161f31] text-slate-300 border border-slate-800 hover:bg-[#1b253b]' 
                      : 'bg-white text-slate-600 border border-slate-200/80 hover:bg-slate-50'
                }`}
              >
                <span className="text-sm">{cat === 'All' ? '🍽️' : getCategoryEmoji(cat)}</span>
                <span>{cat === 'All' ? 'Todos' : cat}</span>
              </button>
            ))}
          </div>

          {/* Horizontal rows for categories */}
          {category === 'All' ? (
            <div className="space-y-6">
              {categories.filter(c => c !== 'All').map(cat => {
                const catItems = menu.filter(m => m.category === cat);
                if (catItems.length === 0) return null;

                return (
                  <div key={cat} className="space-y-2">
                    <div className="flex items-center justify-between px-1">
                      <h4 className="font-bold text-base text-slate-800 flex items-center gap-1.5">
                        <span>{getCategoryEmoji(cat)}</span>
                        <span>{cat}</span>
                      </h4>
                      <button 
                        onClick={() => setCategory(cat)}
                        className="text-xs font-bold text-slate-500 hover:text-emerald-600 cursor-pointer"
                      >
                        Ver {catItems.length}
                      </button>
                    </div>

                    <div className="flex overflow-x-auto gap-4 pb-3 pt-1 scrollbar-hide snap-x snap-mandatory">
                      {catItems.map((item, idx) => renderHorizontalCard(item, undefined, undefined, `${cat}-${item.id}-${idx}`))}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-4 md:gap-5 pt-1">
              {filteredMenu.map((item, idx) => renderVerticalDishCard(item, `filtered-${item.id}-${idx}`))}
            </div>
          )}
        </section>

        {/* SECTION 4: FULL MENU CATALOGUE */}
        <section id="full-menu-section" className="pt-6 border-t border-slate-200/80 mb-12">
          <div className="flex items-center justify-between mb-4 px-1">
            <h3 className="font-black text-lg text-slate-900 flex items-center gap-2">
              <span>Catálogo Completo</span>
              <span className="text-xs bg-slate-100 text-slate-500 px-2.5 py-0.5 rounded-full font-bold">
                {isMenuLoading && menu.length === 0 ? 'Cargando menú...' : `${filteredMenu.length} platillos`}
              </span>
            </h3>

            <button 
              onClick={() => setShowUnavailableItems(!showUnavailableItems)}
              style={showUnavailableItems ? { backgroundColor: brandColor, borderColor: brandColor, color: '#ffffff' } : undefined}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 border cursor-pointer ${
                showUnavailableItems 
                  ? 'text-white shadow-2xs' 
                  : isDarkClient
                    ? 'bg-[#161f31] text-slate-300 border-slate-800 hover:bg-[#1b253b]'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <span>⏰</span>
              <span className="hidden sm:inline">{showUnavailableItems ? 'Solo disponibles' : 'Menú completo'}</span>
            </button>
          </div>

          {isMenuLoading && menu.length === 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-4 md:gap-5">
              {[0, 1, 2, 3].map((idx) => (
                <div key={idx} className="bg-white dark:bg-[#121826] rounded-2xl sm:rounded-[24px] border border-slate-100 dark:border-slate-800/80 overflow-hidden animate-pulse">
                  <div className="aspect-[16/11] bg-slate-100 dark:bg-slate-800" />
                  <div className="p-3.5 space-y-2">
                    <div className="h-4 bg-slate-100 dark:bg-slate-800 rounded-lg w-3/4" />
                    <div className="h-3 bg-slate-100 dark:bg-slate-800 rounded-lg w-1/2" />
                  </div>
                </div>
              ))}
            </div>
          ) : filteredMenu.length === 0 ? (
            <div className="bg-white rounded-3xl p-12 text-center border border-slate-100 shadow-sm max-w-md mx-auto my-6">
              <Search size={40} className="mx-auto text-slate-300 mb-4" />
              <p className="font-bold text-slate-800">No se encontraron platillos</p>
              <p className="text-slate-400 text-xs mt-1">Prueba buscando con palabras como 'hamburguesa', 'bebida' o cambia el filtro de categoría.</p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-4 md:gap-5">
              {filteredMenu.map((item, idx) => renderVerticalDishCard(item, `vertical-${item.id}-${idx}`))}
            </div>
          )}
        </section>

        {/* BRAND FOOTER SECTION MATCHING REFERENCE SCREENSHOT */}
        <footer className="mt-16 mb-8 text-center space-y-3 pt-8 border-t border-slate-200/60 dark:border-slate-800/60">
          <div className="space-y-1">
            <h3 className={`font-black text-xl sm:text-2xl tracking-tight ${
              isDarkClient ? 'text-white' : 'text-slate-900'
            }`}>
              {settings?.restaurantName || "Q' Sandwich"}
            </h3>
            
            {(settings?.slogan || (settings as any)?.tagline) && (
              <p className={`text-xs sm:text-sm font-medium max-w-md mx-auto px-4 ${
                isDarkClient ? 'text-slate-400' : 'text-slate-500'
              }`}>
                {settings?.slogan || (settings as any)?.tagline}
              </p>
            )}

            {settings?.rif && (
              <p className={`text-[11px] font-bold tracking-wider pt-0.5 ${
                isDarkClient ? 'text-slate-500' : 'text-slate-400'
              }`}>
                RIF: {settings.rif}
              </p>
            )}
          </div>

          {/* SOCIAL MEDIA CIRCULAR ICON BUTTONS MATCHING SCREENSHOT */}
          {(settings?.instagramUrl || settings?.tiktokUrl || settings?.whatsappUrl || settings?.facebookUrl || settings?.websiteUrl || settings?.whatsappPhone) && (
            <div className="flex items-center justify-center gap-3 pt-2">
              {/* Instagram */}
              {settings?.instagramUrl && (
                <a
                  href={formatSocialUrl('instagram', settings.instagramUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Instagram"
                  className={`w-11 h-11 rounded-full flex items-center justify-center transition-all hover:scale-110 cursor-pointer shadow-xs border ${
                    isDarkClient 
                      ? 'bg-[#182032] border-slate-700 text-slate-200 hover:bg-slate-700' 
                      : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50 hover:shadow-md'
                  }`}
                >
                  <Instagram size={20} />
                </a>
              )}

              {/* TikTok */}
              {settings?.tiktokUrl && (
                <a
                  href={formatSocialUrl('tiktok', settings.tiktokUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="TikTok"
                  className={`w-11 h-11 rounded-full flex items-center justify-center transition-all hover:scale-110 cursor-pointer shadow-xs border ${
                    isDarkClient 
                      ? 'bg-[#182032] border-slate-700 text-slate-200 hover:bg-slate-700' 
                      : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50 hover:shadow-md'
                  }`}
                >
                  <span className="text-lg leading-none">🎵</span>
                </a>
              )}

              {/* WhatsApp */}
              {(settings?.whatsappUrl || settings?.whatsappPhone) && (
                <a
                  href={formatSocialUrl('whatsapp', settings?.whatsappUrl || settings?.whatsappPhone || '')}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="WhatsApp"
                  className={`w-11 h-11 rounded-full flex items-center justify-center transition-all hover:scale-110 cursor-pointer shadow-xs border ${
                    isDarkClient 
                      ? 'bg-[#182032] border-slate-700 text-slate-200 hover:bg-slate-700' 
                      : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50 hover:shadow-md'
                  }`}
                >
                  <MessageCircle size={20} className="text-emerald-600" />
                </a>
              )}

              {/* Facebook */}
              {settings?.facebookUrl && (
                <a
                  href={formatSocialUrl('facebook', settings.facebookUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Facebook"
                  className={`w-11 h-11 rounded-full flex items-center justify-center transition-all hover:scale-110 cursor-pointer shadow-xs border ${
                    isDarkClient 
                      ? 'bg-[#182032] border-slate-700 text-slate-200 hover:bg-slate-700' 
                      : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50 hover:shadow-md'
                  }`}
                >
                  <span className="text-lg leading-none">📘</span>
                </a>
              )}

              {/* Website */}
              {settings?.websiteUrl && (
                <a
                  href={formatSocialUrl('website', settings.websiteUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Sitio Web"
                  className={`w-11 h-11 rounded-full flex items-center justify-center transition-all hover:scale-110 cursor-pointer shadow-xs border ${
                    isDarkClient 
                      ? 'bg-[#182032] border-slate-700 text-slate-200 hover:bg-slate-700' 
                      : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50 hover:shadow-md'
                  }`}
                >
                  <Globe size={20} />
                </a>
              )}
            </div>
          )}
        </footer>
          </>
        )}

      {/* INLINE CART VIEW */}
      {!submittedVoucher && !qrPreBillData && !sharingItem && !isStaffLoginOpen && !isOrdering && isCartOpen && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-2xl mx-auto space-y-5 pb-10"
        >
          <div className="flex items-center justify-between gap-4 bg-white px-5 py-4 rounded-2xl border border-slate-200/80 shadow-xs text-slate-900">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setIsCartOpen(false)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-colors cursor-pointer"
              >
                <ArrowLeft size={14} /> Volver
              </button>
              <div>
                <h3 className="text-lg sm:text-xl font-black tracking-tight">Tu Carrito</h3>
                <p className="text-xs text-slate-400">Revisa tus artículos y opciones de entrega.</p>
              </div>
            </div>
            <span className="text-xs font-black bg-slate-100 text-slate-700 px-3 py-1 rounded-full">
              {cart.reduce((sum, c) => sum + c.qty, 0)} ítems
            </span>
          </div>

          <div className="bg-white rounded-3xl border border-slate-200/80 text-slate-900 overflow-hidden">
            <div className="p-5 sm:p-6 space-y-4">

              {/* Delivery / Pick Up selector inside Cart Drawer (for non-QR orders) */}
              {!qrTable && ((settings?.deliveryEnabled !== false) || (settings?.pickupEnabled !== false)) && (
                <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/80 mb-6 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                      <Truck size={14} className="text-black" /> Método de Entrega
                    </span>
                    <span className="text-[11px] font-bold text-amber-900 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200/60">
                      {deliveryType === 'delivery' ? `Delivery (+${activeDeliveryZone?.priceUSD.toFixed(2) || '0.00'})` : 'Retiro en Local ($0)'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    {settings?.deliveryEnabled !== false && (
                      <button
                        type="button"
                        onClick={() => setDeliveryType('delivery')}
                        style={deliveryType === 'delivery' ? { backgroundColor: brandColor, borderColor: brandColor, color: '#ffffff' } : undefined}
                        className={`py-2.5 px-3 rounded-xl border text-center transition-all flex items-center justify-center gap-2 cursor-pointer ${
                          deliveryType === 'delivery'
                            ? 'text-white font-extrabold shadow-sm'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100/70 font-semibold text-xs'
                        }`}
                      >
                        <span className="text-sm">🛵</span>
                        <span className="text-xs">Delivery Express</span>
                      </button>
                    )}

                    {settings?.pickupEnabled !== false && (
                      <button
                        type="button"
                        onClick={() => setDeliveryType('pickup')}
                        style={deliveryType === 'pickup' ? { backgroundColor: brandColor, borderColor: brandColor, color: '#ffffff' } : undefined}
                        className={`py-2.5 px-3 rounded-xl border text-center transition-all flex items-center justify-center gap-2 cursor-pointer ${
                          deliveryType === 'pickup'
                            ? 'text-white font-extrabold shadow-sm'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100/70 font-semibold text-xs'
                        }`}
                      >
                        <span className="text-sm">🛍️</span>
                        <span className="text-xs">Retiro en Local</span>
                      </button>
                    )}
                  </div>

                  {/* Delivery Zone Selector inside Cart Drawer */}
                  {deliveryType === 'delivery' && (
                    <div className="pt-2 border-t border-slate-200/60 space-y-2">
                      <label className="block text-[11px] font-extrabold text-slate-600 uppercase tracking-wider">
                        Selecciona la Zona de Envío:
                      </label>
                      <div className="space-y-1.5">
                        {deliveryZones.map(zone => {
                          const isSelected = activeDeliveryZone?.id === zone.id;
                          return (
                            <button
                              key={zone.id}
                              type="button"
                              onClick={() => setSelectedZoneId(zone.id)}
                              className={`w-full p-2.5 rounded-xl border text-left transition-all flex items-center justify-between gap-2 cursor-pointer ${
                                isSelected
                                  ? 'bg-amber-500/10 border-amber-500 text-amber-950 font-bold'
                                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100/60'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span className={`w-3 h-3 rounded-full border flex items-center justify-center shrink-0 ${isSelected ? 'border-amber-600 bg-amber-600' : 'border-slate-300'}`}>
                                  {isSelected && <span className="w-1 h-1 rounded-full bg-white" />}
                                </span>
                                <span className="text-xs font-bold truncate">{zone.name}</span>
                              </div>
                              <span className="text-xs font-black shrink-0">+{formatPrice(zone.priceUSD)} {activeCurrency}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Delivery Minimum Order Alert inside Cart Drawer */}
                  {deliveryType === 'delivery' && minDeliveryOrderEnabled && (
                    <div className="pt-2.5 border-t border-slate-200/60">
                      {isBelowDeliveryMinimum ? (
                        <div className="bg-amber-50 border border-amber-200/90 rounded-2xl p-3.5 space-y-2">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-extrabold text-amber-950 flex items-center gap-1.5">
                              <ShoppingBag size={14} className="text-amber-600" />
                              Pedido Mínimo Delivery: {formatPrice(minDeliveryOrderAmount)} {activeCurrency}
                            </span>
                            <span className="font-black text-amber-800 text-[10.5px] bg-amber-100/90 px-2 py-0.5 rounded-full">
                              Faltan {formatPrice(deliveryMinimumDeficit)}
                            </span>
                          </div>
                          {/* Progress bar */}
                          <div className="w-full bg-amber-200/70 h-2 rounded-full overflow-hidden">
                            <div 
                              className="bg-amber-600 h-full rounded-full transition-all duration-300"
                              style={{ width: `${Math.min(100, (cartTotal / minDeliveryOrderAmount) * 100)}%` }}
                            />
                          </div>
                          <p className="text-[10px] text-amber-800 leading-tight">
                            Te faltan <strong>{formatPrice(deliveryMinimumDeficit)}</strong> en productos para entrega a domicilio. Agrega más ítems o cambia a <strong>Retiro en Local</strong>.
                          </p>
                        </div>
                      ) : (
                        <div className="bg-emerald-50 border border-emerald-200/80 rounded-xl px-3 py-2 flex items-center justify-between text-xs">
                          <span className="font-bold text-emerald-800 flex items-center gap-1.5 text-[11px]">
                            <CheckCircle2 size={13} className="text-emerald-600" />
                            ¡Cumples con el pedido mínimo de delivery ({formatPrice(minDeliveryOrderAmount)})!
                          </span>
                          <span className="text-[9px] font-black text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded-md">✓ OK</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Cart List */}
              <div className="space-y-4 mb-6 overflow-y-auto flex-1 pr-2 max-h-[280px]">
                {cart.map((entry, idx) => (
                  <div key={idx} className="flex justify-between items-center bg-slate-50 p-4 rounded-2xl border border-slate-100">
                    <div className="flex items-center gap-3">
                      <div className="aspect-square w-12 h-12 rounded-xl overflow-hidden bg-slate-200">
                        <img src={entry.item.image || 'https://via.placeholder.com/150'} alt={entry.item.name} className="w-full h-full object-cover" />
                      </div>
                      <div>
                        <span className="font-bold text-sm text-slate-950 block">{entry.item.name}</span>
                        {entry.selectedVariant && (
                          <span className="inline-block text-[10px] bg-indigo-50 border border-indigo-200/80 text-indigo-800 px-2 py-0.5 rounded-md font-black mt-0.5">
                            📏 {entry.selectedVariant.name}
                          </span>
                        )}

                        {/* Selected Custom Options (Plato Armable) */}
                        {entry.selectedCustomOptions && entry.selectedCustomOptions.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1">
                            {entry.selectedCustomOptions.map((opt, oIdx) => (
                              <span key={oIdx} className="text-[9px] bg-emerald-50 border border-emerald-200/80 text-emerald-800 px-1.5 py-0.5 rounded font-bold">
                                🛠️ {opt.groupName}: {opt.name}{opt.price > 0 ? ` (+${formatPrice(opt.price)})` : ''}
                              </span>
                            ))}
                          </div>
                        )}
                        
                        {/* Selected Extras list */}
                        {entry.selectedExtras && entry.selectedExtras.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1">
                            {entry.selectedExtras.map((extra, eIdx) => (
                              <span key={eIdx} className="text-[9px] bg-indigo-50 border border-indigo-100/30 text-indigo-700 px-1.5 py-0.5 rounded font-black">
                                + {extra.name}
                              </span>
                            ))}
                          </div>
                        )}

                        {entry.note && (
                          <span className="text-[10px] bg-amber-50 text-amber-700 px-1.5 py-0.5 rounded-md font-bold inline-block mt-1 border border-amber-100/50 max-w-[150px] truncate" title={entry.note}>
                            {entry.note}
                          </span>
                        )}
                        <span className="text-xs text-slate-400 block mt-0.5">{formatPrice(getCartEntryPrice(entry))} c/u</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-4">
                      {/* Qty Modifiers */}
                      <div className="flex items-center bg-white border border-slate-100 rounded-xl px-2.5 py-1 gap-3 shadow-sm">
                        <button 
                          onClick={() => updateCartQty(idx, -1)}
                          className="font-bold text-slate-500 hover:text-black text-sm"
                        >
                          -
                        </button>
                        <span className="font-mono font-bold text-sm">{entry.qty}</span>
                        <button 
                          onClick={() => updateCartQty(idx, 1)}
                          className="font-bold text-slate-500 hover:text-black text-sm"
                        >
                          +
                        </button>
                      </div>

                      <div className="text-right flex flex-col items-end min-w-[70px]">
                        <span className="font-bold text-sm text-black">{formatPrice(getCartEntryPrice(entry) * entry.qty)}</span>
                        <span className="text-[10px] text-slate-400">{formatBs(toBolivares(getCartEntryPrice(entry) * entry.qty))}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Cupón de Descuento Section */}
              <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 mb-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black text-slate-800 flex items-center gap-1.5 uppercase tracking-wider">
                    <Ticket size={14} className="text-indigo-600" />
                    Cupón de Descuento
                  </span>
                  {appliedCoupon && (
                    <button
                      type="button"
                      onClick={handleRemoveCoupon}
                      className="text-[10px] font-black text-rose-600 hover:underline uppercase cursor-pointer"
                    >
                      Quitar Cupón
                    </button>
                  )}
                </div>

                {appliedCoupon ? (
                  <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="w-7 h-7 rounded-lg bg-emerald-600 text-white flex items-center justify-center font-black text-xs">
                        ✓
                      </span>
                      <div>
                        <span className="font-mono font-black text-xs text-emerald-900 block">
                          {appliedCoupon.code}
                        </span>
                        <span className="text-[10px] text-emerald-700 font-bold block">
                          {appliedCoupon.discountType === 'percentage' 
                            ? `${appliedCoupon.discountValue}% OFF aplicado` 
                            : `-${formatPrice(appliedCoupon.discountValue)} aplicado`}
                        </span>
                      </div>
                    </div>
                    <span className="font-black text-xs text-emerald-700">
                      -{formatPrice(couponDiscountUSD)}
                    </span>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex gap-2">
                      <input
                        type="text"
                        placeholder="Código (ej. BISTRO20)"
                        value={couponCodeInput}
                        onChange={(e) => {
                          setCouponCodeInput(e.target.value.toUpperCase());
                          setCouponError(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleApplyCoupon();
                          }
                        }}
                        className="flex-1 bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold uppercase placeholder:normal-case placeholder:font-sans outline-none focus:border-indigo-600"
                      />
                      <button
                        type="button"
                        onClick={() => handleApplyCoupon()}
                        className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-black text-xs uppercase tracking-wider cursor-pointer shadow-xs"
                      >
                        Aplicar
                      </button>
                    </div>

                    {couponError && (
                      <p className="text-[10px] font-bold text-rose-600">
                        {couponError}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Totals Breakdown inside Cart Drawer */}
              <div className="border-t border-slate-200/80 pt-4 mb-6 space-y-2 bg-slate-50 p-4 rounded-2xl">
                <div className="flex justify-between items-center text-xs text-slate-500 font-medium">
                  <span>Subtotal Productos:</span>
                  <span className="font-bold text-slate-800">{formatPrice(cartTotal)}</span>
                </div>

                {appliedCoupon && couponDiscountUSD > 0 && (
                  <div className="flex justify-between items-center text-xs text-emerald-700 font-bold">
                    <span>Descuento ({appliedCoupon.code}):</span>
                    <span>-{formatPrice(couponDiscountUSD)}</span>
                  </div>
                )}

                {!qrTable && deliveryType === 'delivery' && (
                  <div className="flex justify-between items-center text-xs text-amber-900 font-semibold">
                    <span>Costo Envío ({activeDeliveryZone?.name}):</span>
                    <span className="font-extrabold text-amber-900">+{formatPrice(deliveryFeeUSD)}</span>
                  </div>
                )}

              </div>
              </div>
              <div className="p-5 sm:p-6 bg-slate-50 border-t border-slate-200 space-y-3">
                <div className="flex justify-between items-baseline">
                  <span className="text-xs font-black text-slate-700 uppercase tracking-wider">
                    {qrTable ? 'Total de Esta Ronda:' : 'Total a Pagar:'}
                  </span>
                  <div className="text-right">
                    <span className="text-xl font-black text-slate-950">{formatPrice(grandTotalUSD)}</span>
                    <span className="text-xs text-slate-500 font-bold ml-2">{formatBs(toBolivares(grandTotalUSD))}</span>
                  </div>
                </div>

                <button 
                  disabled={(qrTable !== null && settings?.qrOrderingEnabled === false) || isBelowDeliveryMinimum}
                  onClick={() => {
                    if (isBelowDeliveryMinimum) {
                      alert(`El pedido mínimo para delivery es de ${formatPrice(minDeliveryOrderAmount)}. Te faltan ${formatPrice(deliveryMinimumDeficit)} en productos.`);
                      return;
                    }
                    setQrSubmitError(null);
                    setIsOrdering(true);
                  }}
                  style={{ backgroundColor: brandColor, color: '#ffffff' }}
                  className="w-full text-white p-4 sm:p-5 rounded-2xl font-bold text-sm flex justify-center items-center gap-2 hover:scale-[1.01] transition-transform disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shadow-lg"
                >
                  {qrTable 
                    ? (settings?.qrOrderingEnabled === false ? 'Pedidos QR Desactivados' : `Enviar Ronda a Cocina (${formatTableLabel(qrTable.number)})`) 
                    : isBelowDeliveryMinimum
                      ? `Mínimo Delivery: ${formatPrice(minDeliveryOrderAmount)} (Faltan ${formatPrice(deliveryMinimumDeficit)})`
                      : 'Proceder al Pago'} <ArrowRight size={18} />
                </button>
              </div>
          </div>
        </motion.div>
      )}

      {/* CHECKOUT FLOW WIZARD INLINE VIEW */}
      {!submittedVoucher && !qrPreBillData && !sharingItem && !isStaffLoginOpen && isOrdering && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-2xl mx-auto space-y-5 pb-10"
        >
          <div className="flex items-center justify-between gap-4 bg-white px-5 py-4 rounded-2xl border border-slate-200/80 shadow-xs text-slate-900">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setQrSubmitError(null);
                  setIsOrdering(false);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-colors cursor-pointer"
              >
                <ArrowLeft size={14} /> Volver
              </button>
              <div>
                <h3 className="text-lg sm:text-xl font-black tracking-tight text-slate-900">
                  {qrTable ? `${formatTableLabel(qrTable.number)} - Enviar Ronda a Cocina` : 'Formulario de Pago'}
                </h3>
                <p className="text-xs text-slate-400">
                  {qrTable ? 'Tu mesa seguirá abierta para seguir pidiendo cuando desees.' : 'Completa tus datos de envío y pago.'}
                </p>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-3xl border border-slate-200/80 p-5 sm:p-6 space-y-5 text-slate-900">

              {qrTable ? (
                /* Streamlined Dine-in QR Kitchen Dispatch */
                <div className="space-y-5">
                  <div className="bg-indigo-50/70 border border-indigo-100 rounded-2xl p-3.5 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-black uppercase tracking-wider text-indigo-800">
                        Platillos de esta ronda ({cart.reduce((sum, c) => sum + c.qty, 0)})
                      </span>
                      <span className="text-[10px] font-extrabold bg-white text-indigo-700 px-2 py-0.5 rounded-full border border-indigo-200">
                        Mesa Abierta
                      </span>
                    </div>
                    <div className="space-y-1 max-h-36 overflow-y-auto pr-1">
                      {cart.map((entry, idx) => (
                        <div key={idx} className="flex items-center justify-between text-xs text-slate-800">
                          <span className="truncate pr-2 font-semibold">
                            {entry.qty}x {entry.item.name}{entry.selectedVariant ? ` (${entry.selectedVariant.name})` : ''}
                          </span>
                          <span className="font-bold shrink-0">{formatPrice(getCartEntryPrice(entry) * entry.qty)}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-3">
                    <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-400">
                      Identificación del Comensal
                    </label>
                    <div className="relative">
                      <UserIcon className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                      <input 
                        type="text" 
                        placeholder="Escribe tu Nombre (Ej. Tomás)" 
                        value={customerName}
                        onChange={e => setCustomerName(e.target.value)}
                        className="w-full pl-12 pr-4 py-4 bg-slate-50 border border-slate-100 rounded-2xl outline-none focus:border-black transition-colors text-sm font-medium"
                      />
                    </div>
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      💡 Esta ronda va directo a cocina y se suma a la cuenta abierta de {formatTableLabel(qrTable.number)}. Al terminar podrás pagar todo junto con el mesero o en caja.
                    </p>
                  </div>

                  {qrSubmitError && (
                    <div className="bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold rounded-2xl p-3">
                      {qrSubmitError}
                    </div>
                  )}

                  <div className="border-t border-slate-100 pt-5 space-y-4">
                    <div className="flex justify-between items-center">
                      <span className="text-xs font-bold text-slate-500 uppercase tracking-widest">Total de Esta Ronda</span>
                      <div className="text-right">
                        <span className="block text-2xl font-black">{formatPrice(grandTotalUSD)}</span>
                        <span className="block text-xs text-slate-500 font-bold">{formatBs(toBolivares(grandTotalUSD))}</span>
                      </div>
                    </div>

                    {activeTableOrders.length > 0 && (
                      <div className="bg-slate-50 border border-slate-200/70 rounded-2xl px-4 py-2.5 flex items-center justify-between text-xs">
                        <span className="text-slate-600 font-semibold">
                          Consumo previo ({formatPrice(tableTotalUSD)}) + esta ronda:
                        </span>
                        <span className="font-black text-slate-900">
                          {formatPrice(tableTotalUSD + grandTotalUSD)}
                        </span>
                      </div>
                    )}

                    <button 
                      onClick={submitOrder}
                      disabled={isSubmitting || !isRestaurantOpen || !customerName.trim()}
                      style={{ backgroundColor: brandColor, color: '#ffffff' }}
                      className="w-full text-white p-5 rounded-2xl font-bold text-sm flex justify-center items-center gap-2 hover:scale-[1.01] transition-transform disabled:opacity-40 disabled:hover:scale-100 disabled:cursor-not-allowed shadow-lg cursor-pointer"
                    >
                      {isSubmitting ? (
                        <>Enviando a Cocina... <span className="animate-pulse">⏳</span></>
                      ) : !isRestaurantOpen ? (
                        <>Tienda Cerrada Temporalmente 🕒</>
                      ) : (
                        <>Confirmar y Enviar a Cocina 🍳</>
                      )}
                    </button>
                  </div>
                </div>
              ) : (
                /* Original Delivery / Pickup wizard form */
                <>
                  {/* Delivery / Pick Up Summary Card (Eliminates redundant re-selection) */}
                  {!isEditingDeliveryInCheckout ? (
                    <div className="bg-slate-50 border border-slate-200/90 rounded-2xl p-3.5 sm:p-4 mb-4 flex items-center justify-between gap-3 shadow-2xs">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center text-lg shrink-0 ${
                          deliveryType === 'delivery' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'
                        }`}>
                          {deliveryType === 'delivery' ? '🛵' : '🛍️'}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-black text-slate-900 truncate">
                              {deliveryType === 'delivery' ? 'Delivery Express' : 'Retiro en Local (Pick Up)'}
                            </span>
                            <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full shrink-0 ${
                              deliveryType === 'delivery' ? 'bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-900'
                            }`}>
                              {deliveryType === 'delivery' ? `+${formatPrice(deliveryFeeUSD)}` : formatPrice(0)}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 truncate mt-0.5">
                            {deliveryType === 'delivery' 
                              ? `Zona: ${activeDeliveryZone?.name || 'General'}` 
                              : 'Retiro directo en el restaurante'}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsEditingDeliveryInCheckout(true)}
                        className="text-xs font-bold text-indigo-600 hover:text-indigo-800 bg-white border border-slate-200 px-3 py-1.5 rounded-xl hover:bg-slate-50 transition-colors shrink-0 cursor-pointer shadow-2xs"
                      >
                        Cambiar
                      </button>
                    </div>
                  ) : (
                    /* Inline Modifier for Delivery/Pickup if the user clicks "Cambiar" */
                    <div className="bg-slate-50 border border-slate-200 p-4 rounded-2xl mb-4 space-y-3">
                      <div className="flex justify-between items-center">
                        <h4 className="font-bold text-xs uppercase tracking-widest text-slate-500">Modificar Tipo de Entrega</h4>
                        <button
                          type="button"
                          onClick={() => setIsEditingDeliveryInCheckout(false)}
                          className="text-[11px] font-bold text-slate-600 hover:text-black bg-white px-2.5 py-1 rounded-lg border border-slate-200 cursor-pointer"
                        >
                          Listo ✓
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        {settings?.deliveryEnabled !== false && (
                          <button
                            type="button"
                            onClick={() => setDeliveryType('delivery')}
                            style={deliveryType === 'delivery' ? { backgroundColor: brandColor, borderColor: brandColor, color: '#ffffff' } : undefined}
                            className={`p-3 rounded-xl border text-center transition-all flex flex-col items-center justify-center gap-1 cursor-pointer ${
                              deliveryType === 'delivery'
                                ? 'text-white shadow-sm font-bold'
                                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100 text-xs'
                            }`}
                          >
                            <span className="text-base">🛵</span>
                            <span className="text-xs font-bold">Delivery Express</span>
                            <span className={`text-[9px] font-black px-1.5 py-0.5 rounded ${deliveryType === 'delivery' ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-900'}`}>
                              +{formatPrice(deliveryFeeUSD)}
                            </span>
                          </button>
                        )}

                        {settings?.pickupEnabled !== false && (
                          <button
                            type="button"
                            onClick={() => setDeliveryType('pickup')}
                            style={deliveryType === 'pickup' ? { backgroundColor: brandColor, borderColor: brandColor, color: '#ffffff' } : undefined}
                            className={`p-3 rounded-xl border text-center transition-all flex flex-col items-center justify-center gap-1 cursor-pointer ${
                              deliveryType === 'pickup'
                                ? 'text-white shadow-sm font-bold'
                                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100 text-xs'
                            }`}
                          >
                            <span className="text-base">🛍️</span>
                            <span className="text-xs font-bold">Retiro en Local</span>
                            <span className={`text-[9px] font-black px-1.5 py-0.5 rounded ${deliveryType === 'pickup' ? 'bg-white/20 text-white' : 'bg-emerald-100 text-emerald-900'}`}>
                              {formatPrice(0)}
                            </span>
                          </button>
                        )}
                      </div>

                      {deliveryType === 'delivery' && (
                        <div className="pt-2 border-t border-slate-200/80 space-y-1.5">
                          <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider block">
                            Zona de Cobertura:
                          </label>
                          <div className="space-y-1">
                            {deliveryZones.map(zone => {
                              const isSelected = activeDeliveryZone?.id === zone.id;
                              return (
                                <button
                                  key={zone.id}
                                  type="button"
                                  onClick={() => setSelectedZoneId(zone.id)}
                                  className={`w-full p-2.5 rounded-xl border text-left transition-all flex items-center justify-between gap-2 text-xs cursor-pointer ${
                                    isSelected
                                      ? 'bg-amber-500/10 border-amber-500 text-amber-950 font-bold'
                                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                  }`}
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span className={`w-3 h-3 rounded-full border flex items-center justify-center shrink-0 ${isSelected ? 'border-amber-600 bg-amber-600' : 'border-slate-300'}`}>
                                      {isSelected && <span className="w-1 h-1 rounded-full bg-white" />}
                                    </span>
                                    <span className="truncate font-bold">{zone.name}</span>
                                  </div>
                                  <span className="font-black shrink-0">+{formatPrice(zone.priceUSD)}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Minimum Order Warning in Checkout Modal */}
                  {deliveryType === 'delivery' && isBelowDeliveryMinimum && (
                    <div className="bg-amber-50 border border-amber-200/90 rounded-2xl p-4 mb-4 space-y-2.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-extrabold text-amber-950 flex items-center gap-1.5">
                          <ShoppingBag size={15} className="text-amber-600" />
                          Pedido mínimo para delivery no alcanzado
                        </span>
                        <span className="font-black text-amber-800 text-[11px] bg-amber-100 px-2 py-0.5 rounded-full">
                          Mínimo: {formatPrice(minDeliveryOrderAmount)} {activeCurrency}
                        </span>
                      </div>
                      <p className="text-xs text-amber-800 leading-relaxed">
                        Tu subtotal actual es de <strong>{formatPrice(cartTotal)} {activeCurrency}</strong>. Se requiere un pedido mínimo de <strong>{formatPrice(minDeliveryOrderAmount)} {activeCurrency}</strong> en productos (te faltan <strong>{formatPrice(deliveryMinimumDeficit)} {activeCurrency}</strong>).
                      </p>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setIsOrdering(false);
                            setIsCartOpen(true);
                          }}
                          className="text-xs font-black text-amber-900 bg-amber-200/80 hover:bg-amber-200 px-3 py-1.5 rounded-xl transition-colors cursor-pointer"
                        >
                          + Agregar más productos al carrito
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeliveryType('pickup')}
                          className="text-xs font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 px-3 py-1.5 rounded-xl transition-colors cursor-pointer"
                        >
                          Cambiar a Retiro en Local ($0)
                        </button>
                      </div>
                    </div>
                  )}

                  {/* 1. Address / Customer Info Section */}
                  <div className="space-y-4 mb-6">
                    <h4 className="font-bold text-xs uppercase tracking-widest text-slate-400">
                      {deliveryType === 'delivery' ? 'Datos de Dirección de Envío' : 'Datos de Contacto para Retirar'}
                    </h4>
                    <div className="relative">
                      <UserIcon className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                      <input 
                        type="text" 
                        placeholder="Tu Nombre Completo" 
                        value={customerName}
                        onChange={e => setCustomerName(e.target.value)}
                        className="w-full pl-12 pr-4 py-4 bg-slate-50 border border-slate-100 rounded-2xl outline-none focus:border-black transition-colors text-sm font-medium"
                      />
                    </div>
                    <div className="relative">
                      <Phone className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                      <input 
                        type="text" 
                        placeholder="Tu Teléfono de Contacto" 
                        value={customerPhone}
                        onChange={e => setCustomerPhone(e.target.value)}
                        className="w-full pl-12 pr-4 py-4 bg-slate-50 border border-slate-100 rounded-2xl outline-none focus:border-black transition-colors text-sm font-medium"
                      />
                    </div>
                    
                    {deliveryType === 'delivery' && (
                      <>
                        <div className="relative">
                          <MapPin className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                          <input 
                            type="text" 
                            placeholder="Dirección Completa de Envío (Calle, Res., Apto)" 
                            value={customerAddress}
                            onChange={e => setCustomerAddress(e.target.value)}
                            className="w-full pl-12 pr-4 py-4 bg-slate-50 border border-slate-100 rounded-2xl outline-none focus:border-black transition-colors text-sm font-medium"
                          />
                        </div>

                        <div className="relative">
                          <input 
                            type="text" 
                            placeholder="Punto de Referencia / Edificio / Color de Fachada (Opcional)" 
                            value={deliveryReference}
                            onChange={e => setDeliveryReference(e.target.value)}
                            className="w-full px-4 py-3 bg-slate-50 border border-slate-100 rounded-2xl outline-none focus:border-black transition-colors text-xs font-medium"
                          />
                        </div>
                        
                        <div className="relative">
                          <Navigation className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 -rotate-45" size={18} />
                          <input 
                            type="text" 
                            placeholder="Enlace de ubicación GPS (Ej. Google Maps, WhatsApp)" 
                            value={whatsappLocation}
                            onChange={e => setWhatsappLocation(e.target.value)}
                            className="w-full pl-12 pr-4 py-4 bg-slate-50 border border-slate-100 rounded-2xl outline-none focus:border-black transition-colors text-sm font-medium"
                          />
                          <span className="text-[10px] text-slate-400 block mt-1 px-1">
                            💡 Comparte el enlace de tu ubicación GPS para que el repartidor llegue con precisión.
                          </span>
                        </div>
                      </>
                    )}
                  </div>

                  {/* 2. Payment Selector (Synced strictly with enabled settings.paymentMethodsList) */}
                  <div className="space-y-4 mb-6">
                    <h4 className="font-bold text-xs uppercase tracking-widest text-slate-400">Método de Pago</h4>
                    <div className={`grid gap-3 ${
                      availableClientPaymentMethods.length >= 4 ? 'grid-cols-2 sm:grid-cols-4' :
                      availableClientPaymentMethods.length === 3 ? 'grid-cols-3' :
                      availableClientPaymentMethods.length === 2 ? 'grid-cols-2' : 'grid-cols-1'
                    }`}>
                      {availableClientPaymentMethods.map((m: any) => {
                        const norm = normalizeMethodCode(m.id);
                        const isSelected = paymentMethod === m.id;
                        const icon = norm === 'pago_movil' ? '📱'
                          : norm === 'zelle' ? '📧'
                          : norm === 'cash' || norm === 'efectivo_bs' ? '💵'
                          : norm === 'pesos_cop' ? '🇨🇴'
                          : norm === 'binance' ? '🪙'
                          : norm === 'punto' ? '💳'
                          : '🏦';
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => setPaymentMethod(m.id)}
                            style={isSelected ? { backgroundColor: brandColor, borderColor: brandColor, color: '#ffffff' } : undefined}
                            className={`p-4 rounded-2xl border text-center transition-all flex flex-col items-center gap-1.5 cursor-pointer ${
                              isSelected
                                ? 'text-white shadow-lg'
                                : 'bg-slate-50 text-slate-500 border-slate-100 hover:bg-slate-100'
                            }`}
                          >
                            <span>{icon}</span>
                            <span className="font-bold text-xs">{m.name}</span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Account Details Box */}
                    <div className="p-4 bg-indigo-50 border border-indigo-100 rounded-2xl text-xs text-indigo-950 flex gap-2">
                      <Info size={16} className="text-indigo-600 shrink-0" />
                      <div>
                        {normClientMethod === 'pago_movil' && (
                          <div className="space-y-1">
                            <span className="font-bold block">Datos de {selectedClientMethodObj?.name || 'Pago Móvil'}:</span>
                            <span>Banco: <strong className="text-indigo-700">{selectedClientMethodObj?.details?.bank || settings?.pagoMovilBanco || 'Banesco'}</strong></span><br />
                            <span>Teléfono: <strong className="text-indigo-700">{selectedClientMethodObj?.details?.phone || settings?.pagoMovilPhone || '0412-1234567'}</strong></span><br />
                            <span>Cédula/RIF: <strong className="text-indigo-700">{selectedClientMethodObj?.details?.idNumber || selectedClientMethodObj?.details?.accountHolder || settings?.pagoMovilId || 'V-12345678'}</strong></span><br />
                            <span className="text-slate-400 block mt-1 font-mono">Monto a Transferir: <strong className="text-black">{formatBs(toBolivares(grandTotalUSD))}</strong></span>
                          </div>
                        )}
                        {normClientMethod === 'zelle' && (
                          <div className="space-y-1">
                            <span className="font-bold block">Datos de {selectedClientMethodObj?.name || 'Zelle'}:</span>
                            <span>Correo: <strong className="text-indigo-700">{selectedClientMethodObj?.details?.email || settings?.zelleEmail || 'pagos@bistroflow.com'}</strong></span><br />
                            <span>Beneficiario: <strong className="text-indigo-700">{selectedClientMethodObj?.details?.accountHolder || settings?.zelleName || 'BistroFlow SL'}</strong></span><br />
                            <span className="text-slate-400 block mt-1 font-mono">Monto a Transferir: <strong className="text-black">{formatPrice(grandTotalUSD)}</strong></span>
                          </div>
                        )}
                        {isCashUSDMethod && (
                          <div className="space-y-1">
                            <span className="font-bold block">{deliveryType === 'delivery' ? 'Pago Contra Entrega (Efectivo):' : 'Pago al Retirar (Efectivo):'}</span>
                            <span>Prepara el monto exacto para dárselo al {deliveryType === 'delivery' ? 'repartidor' : 'cajero'} cuando {deliveryType === 'delivery' ? 'llegue tu pedido' : 'vengas a retirar'}.</span><br />
                            <span className="font-semibold block mt-1">Total: {formatPrice(grandTotalUSD)} ({formatBs(toBolivares(grandTotalUSD))})</span>
                          </div>
                        )}
                        {isCopMethodSelected && (
                          <div className="space-y-1">
                            <span className="font-bold block">🇨🇴 Pago en Pesos Colombianos (COP):</span>
                            {selectedClientMethodObj?.details?.bank && (
                              <><span>Banco / Canal: <strong className="text-indigo-700">{selectedClientMethodObj.details.bank}</strong></span><br /></>
                            )}
                            {selectedClientMethodObj?.details?.phone && (
                              <><span>Cuenta / Nequi / Teléfono: <strong className="text-indigo-700">{selectedClientMethodObj.details.phone}</strong></span><br /></>
                            )}
                            {selectedClientMethodObj?.details?.holderName && (
                              <><span>Titular: <strong className="text-indigo-700">{selectedClientMethodObj.details.holderName}</strong></span><br /></>
                            )}
                            {selectedClientMethodObj?.details?.notes && (
                              <span className="text-indigo-900 block">{selectedClientMethodObj.details.notes}</span>
                            )}
                            <span className="text-slate-500 block mt-1 font-mono">
                              Tasa aplicada: <strong>1 {currencySymbol} = {copRate.toLocaleString('es-CO')} COP</strong>
                            </span>
                            <span className="text-slate-600 block font-mono">
                              Total en Pesos: <strong className="text-black text-sm">{formatCOP(toCOP(grandTotalUSD))}</strong>
                            </span>
                          </div>
                        )}
                        {!['pago_movil', 'zelle', 'cash', 'pesos_cop'].includes(normClientMethod) && (
                          <div className="space-y-1">
                            <span className="font-bold block">Datos de {selectedClientMethodObj?.name || paymentMethod}:</span>
                            {selectedClientMethodObj?.details?.bank && (
                              <><span>Banco / Plataforma: <strong className="text-indigo-700">{selectedClientMethodObj.details.bank}</strong></span><br /></>
                            )}
                            {selectedClientMethodObj?.details?.phone && (
                              <><span>Teléfono / Cuenta: <strong className="text-indigo-700 font-mono">{selectedClientMethodObj.details.phone}</strong></span><br /></>
                            )}
                            {selectedClientMethodObj?.details?.email && (
                              <><span>Correo / Usuario: <strong className="text-indigo-700 font-mono">{selectedClientMethodObj.details.email}</strong></span><br /></>
                            )}
                            {selectedClientMethodObj?.details?.accountHolder && (
                              <><span>Titular: <strong className="text-indigo-700">{selectedClientMethodObj.details.accountHolder}</strong></span><br /></>
                            )}
                            {selectedClientMethodObj?.details?.notes && (
                              <span className="text-indigo-900 block">{selectedClientMethodObj.details.notes}</span>
                            )}
                            <span className="font-semibold block mt-1">Total: {formatPrice(grandTotalUSD)} ({formatBs(toBolivares(grandTotalUSD))})</span>
                          </div>
                        )}
                      </div>
                    </div>

                    {isCashUSDMethod && (
                      <DivisaCashCalculator
                        totalUSD={grandTotalUSD}
                        currentRateBs={currentRateBs}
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
                        isCopEnabled={isCopMethodEnabled}
                        availableMethods={availableClientPaymentMethods}
                        financeAccounts={activeFinanceAccounts}
                        changePaymentMethodId={changePaymentMethodId}
                        onChangePaymentMethodId={(id, name) => {
                          setChangePaymentMethodId(id);
                          setChangePaymentMethodName(name || '');
                        }}
                        showAccountPicker={false}
                        allowAbono={false}
                        businessDefaultBank={settings?.pagoMovilBanco}
                      />
                    )}

                    {/* Reference Code & Receipt Upload for Digital Payments */}
                    {paymentRequiresProof && (
                      <div className="space-y-4">
                        <div>
                          <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-2">
                            Número de Referencia <span className="text-rose-500 font-extrabold">(OBLIGATORIO)</span>
                          </label>
                          <div className="relative">
                            <CreditCard className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                            <input 
                              type="text" 
                              placeholder="Ingresa los dígitos de la referencia de pago" 
                              value={paymentReference}
                              onChange={e => setPaymentReference(e.target.value)}
                              className="w-full pl-12 pr-4 py-4 bg-slate-50 border border-slate-100 rounded-2xl outline-none focus:border-black transition-colors text-sm font-medium font-mono"
                            />
                          </div>
                        </div>

                        <div>
                          <div className="flex justify-between items-center mb-2">
                            <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-400">
                              Foto / Captura del Comprobante <span className="text-rose-500 font-extrabold">(OBLIGATORIO)</span>
                            </label>
                            {paymentReceiptImage && (
                              <button 
                                type="button" 
                                onClick={() => setPaymentReceiptImage(null)} 
                                className="text-[10px] font-bold text-rose-500 hover:underline"
                              >
                                Eliminar foto
                              </button>
                            )}
                          </div>

                          <label className={`w-full flex flex-col items-center justify-center border-2 border-dashed rounded-3xl p-4 cursor-pointer transition-all ${paymentReceiptImage ? 'border-emerald-500 bg-emerald-50/20' : 'border-slate-200 hover:border-black'}`}>
                            <input 
                              type="file" 
                              accept="image/*" 
                              onChange={handleClientReceiptImageChange} 
                              className="hidden" 
                            />
                            {isUploadingReceipt ? (
                              <span className="text-xs text-slate-400 animate-pulse font-medium">Procesando imagen...</span>
                            ) : paymentReceiptImage ? (
                              <div className="flex items-center gap-3">
                                <div className="w-12 h-12 rounded-xl overflow-hidden bg-slate-100 border border-emerald-200 flex-shrink-0">
                                  <img src={paymentReceiptImage} alt="Comprobante" className="w-full h-full object-cover" />
                                </div>
                                <div className="text-left">
                                  <span className="text-xs font-bold text-emerald-800 block">Comprobante Cargado ✓</span>
                                  <span className="text-[10px] text-emerald-600 block">Captura adjunta</span>
                                </div>
                              </div>
                            ) : (
                              <div className="text-center py-1">
                                <Upload className="mx-auto text-slate-400 mb-1" size={20} />
                                <span className="text-xs font-bold text-slate-700 block">Subir captura o foto del comprobante</span>
                                <span className="text-[10px] text-slate-400 block">PNG, JPG o captura de pantalla</span>
                              </div>
                            )}
                          </label>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Total & Delivery Fee Breakdown */}
                  <div className="p-4 bg-slate-50 border border-slate-200/80 rounded-2xl space-y-2 mb-6">
                    <div className="flex justify-between items-center text-xs text-slate-500 font-medium">
                      <span>Subtotal de productos:</span>
                      <span className="font-bold text-slate-800">{formatPrice(cartTotal)}</span>
                    </div>
                    {appliedCoupon && couponDiscountUSD > 0 && (
                      <div className="flex justify-between items-center text-xs text-emerald-700 font-bold">
                        <span>Descuento Cupón ({appliedCoupon.code}):</span>
                        <span>-{formatPrice(couponDiscountUSD)}</span>
                      </div>
                    )}
                    {deliveryType === 'delivery' && (
                      <div className="flex justify-between items-center text-xs text-amber-900 font-medium">
                        <span>Envío ({activeDeliveryZone?.name || 'Delivery'}):</span>
                        <span className="font-extrabold text-amber-900">+{formatPrice(deliveryFeeUSD)}</span>
                      </div>
                    )}
                    <div className="flex justify-between items-baseline border-t border-slate-200/80 pt-2 text-slate-900">
                      <span className="font-black text-sm">TOTAL A PAGAR ({activeCurrency}):</span>
                      <div className="text-right">
                        <span className="block font-black text-lg text-slate-950">{formatPrice(grandTotalUSD)}</span>
                        <span className="block text-xs font-bold text-slate-500">{formatBs(toBolivares(grandTotalUSD))}</span>
                        {paymentMethod === 'pesos_cop' && (
                          <span className="block text-xs font-extrabold text-amber-700 mt-0.5">
                            🇨🇴 {formatCOP(toCOP(grandTotalUSD))}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Submit Order button */}
                  <button 
                    onClick={submitOrder}
                    disabled={
                      isSubmitting ||
                      !isRestaurantOpen ||
                      isBelowDeliveryMinimum ||
                      !customerName.trim() || 
                      !customerPhone.trim() || 
                      (deliveryType === 'delivery' && !customerAddress.trim()) || 
                      (paymentRequiresProof && (!paymentReference.trim() || !paymentReceiptImage))
                    }
                    style={{ backgroundColor: brandColor, color: '#ffffff' }}
                    className="w-full text-white p-5 rounded-2xl font-bold text-sm flex flex-col items-center justify-center gap-0.5 hover:scale-[1.01] transition-transform disabled:opacity-40 disabled:hover:scale-100 disabled:cursor-not-allowed shadow-xl cursor-pointer"
                  >
                    {isSubmitting ? (
                      <span className="flex items-center gap-2">Enviando Pedido... <span className="animate-pulse">⏳</span></span>
                    ) : !isRestaurantOpen ? (
                      <span>Tienda Cerrada Temporalmente 🕒</span>
                    ) : isBelowDeliveryMinimum ? (
                      <>
                        <span className="flex items-center gap-2 text-sm text-amber-200">
                          Mínimo de Delivery no alcanzado ({formatPrice(minDeliveryOrderAmount)})
                        </span>
                        <span className="text-[10px] text-amber-400 font-normal">
                          Faltan {formatPrice(deliveryMinimumDeficit)} en productos o cambia a Retiro en Local
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="flex items-center gap-2 text-base">
                          Confirmar Pedido ({formatPrice(grandTotalUSD)}) <Navigation size={18} className="-rotate-45" />
                        </span>
                        <span className="text-[10px] text-amber-300 font-normal">
                          {deliveryType === 'delivery' ? `Incluye ${formatPrice(deliveryFeeUSD)} ${activeCurrency} de envío (${activeDeliveryZone?.name})` : `Retiro en Local (${formatPrice(0)} de envío)`}
                        </span>
                      </>
                    )}
                  </button>
                </>
              )}
          </div>
        </motion.div>
      )}

      {/* SECURE ENTERPRISE STAFF PORTAL INLINE VIEW */}
      {!submittedVoucher && !qrPreBillData && !sharingItem && isStaffLoginOpen && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-md mx-auto space-y-5 pb-10"
        >
          <div className="flex items-center justify-between gap-4 bg-white px-5 py-4 rounded-2xl border border-slate-200/80 shadow-xs text-slate-900">
            <button
              type="button"
              onClick={() => {
                setIsStaffLoginOpen(false);
                setLoginError('');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-colors cursor-pointer"
            >
              <ArrowLeft size={14} /> Volver al Menú
            </button>
            <span className="text-xs font-extrabold uppercase tracking-wider text-slate-400">Acceso Staff</span>
          </div>

          <div className="bg-white rounded-3xl p-6 sm:p-8 border border-slate-200/80 text-slate-900 flex flex-col justify-between">

              <div className="text-center mb-5">
                <div className="w-12 h-12 bg-slate-100 text-slate-900 rounded-2xl mx-auto flex items-center justify-center mb-2.5 border border-slate-200/80 shadow-xs">
                  <KeyRound size={22} className="text-slate-800" />
                </div>
                <h3 className="text-xl font-black text-slate-900 tracking-tight">Iniciar Sesión</h3>
                <p className="text-xs text-slate-400 mt-0.5">Ingresa tu correo y PIN para acceder</p>
              </div>

              {/* Security Shield Banner */}
              <div className="bg-slate-50 border border-slate-200/70 rounded-2xl p-2.5 mb-4 flex items-center justify-between text-[11px] text-slate-600">
                <div className="flex items-center gap-2">
                  <Lock size={13} className="text-emerald-600 shrink-0" />
                  <span className="font-semibold text-slate-700">Protección de Seguridad Activa</span>
                </div>
                {attemptsRemaining !== null && !lockoutInfo?.isLocked && (
                  <span className={`font-mono font-bold text-[10px] px-2 py-0.5 rounded-full ${
                    attemptsRemaining <= 2 ? 'bg-rose-100 text-rose-700' : 'bg-slate-200 text-slate-700'
                  }`}>
                    {attemptsRemaining} {attemptsRemaining === 1 ? 'intento' : 'intentos'}
                  </span>
                )}
              </div>

              {/* Lockout Warning Banner */}
              {lockoutInfo?.isLocked && (
                <div className="bg-rose-50 text-rose-700 text-xs p-4 rounded-2xl text-center mb-4 font-bold border border-rose-200 space-y-1">
                  <div className="flex items-center justify-center gap-1.5 text-rose-800">
                    <Lock size={15} />
                    <span>Acceso Temporalmente Bloqueado</span>
                  </div>
                  <p className="text-[11px] font-medium text-rose-600">
                    Se detectaron 5 intentos fallidos. Bloqueo temporal por {lockoutInfo.remainingMinutes || 15} min.
                  </p>
                </div>
              )}

              {loginError && !lockoutInfo?.isLocked && (
                <div className="bg-rose-50 text-rose-600 text-xs p-3 rounded-xl text-center mb-4 font-bold border border-rose-100 animate-shake">
                  {loginError}
                </div>
              )}

              {/* STEP 1: VERIFICAR CORREO */}
              {staffAuthStep === 1 && (
                <form onSubmit={handleVerifyStaffEmail} className="space-y-4">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Correo Electrónico
                    </label>
                    <div className="relative">
                      <Mail size={15} className="absolute left-3.5 top-3.5 text-slate-400" />
                      <input 
                        type="email"
                        required
                        disabled={isLoggingIn || lockoutInfo?.isLocked}
                        value={staffEmail}
                        onChange={(e) => {
                          setStaffEmail(e.target.value);
                          setLoginError('');
                        }}
                        placeholder="ej: usuario@restaurante.com"
                        className="w-full pl-10 pr-3 py-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:border-black focus:bg-white transition-all disabled:opacity-50"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isLoggingIn || lockoutInfo?.isLocked || !staffEmail.trim()}
                    style={{ backgroundColor: brandColor, color: '#ffffff' }}
                    className="w-full py-3.5 text-white rounded-xl text-xs font-black transition-all flex items-center justify-center gap-2 cursor-pointer shadow-md hover:scale-[1.01] active:scale-98 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {isLoggingIn ? (
                      <>
                        <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        <span>Verificando correo...</span>
                      </>
                    ) : (
                      <>
                        <span>Siguiente</span>
                        <ArrowRight size={16} />
                      </>
                    )}
                  </button>
                </form>
              )}

              {/* STEP 2: INGRESAR PIN */}
              {staffAuthStep === 2 && (
                <form onSubmit={handleStaffLogin} className="space-y-3.5">
                  {/* Account Card */}
                  <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 font-black text-xs flex items-center justify-center shrink-0 border border-emerald-200">
                        <UserCheck size={16} />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1">
                          <h4 className="font-black text-slate-900 text-xs truncate">
                            {staffVerifiedAccount?.name || 'Colaborador'}
                          </h4>
                          <CheckCircle2 size={12} className="text-emerald-500 shrink-0" />
                        </div>
                        <p className="text-[10px] text-slate-500 font-bold truncate">
                          {staffVerifiedAccount?.role?.toUpperCase() || 'PERSONAL'} • <span className="font-mono text-slate-400 font-normal">{staffEmail}</span>
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setStaffAuthStep(1);
                        setPin('');
                        setLoginError('');
                      }}
                      className="px-2 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-600 font-bold text-[10px] border border-slate-200 transition-colors cursor-pointer shrink-0"
                    >
                      Cambiar
                    </button>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-[11px] font-bold text-slate-600">
                        PIN de Acceso
                      </label>
                      <span className="text-[10px] text-slate-400 font-medium">4 a 6 dígitos</span>
                    </div>
                    <div className="relative">
                      <KeyRound size={15} className="absolute left-3.5 top-3 text-slate-400" />
                      <input 
                        type={showPassword ? 'text' : 'password'}
                        inputMode="numeric"
                        pattern="[0-9]*"
                        maxLength={6}
                        required
                        disabled={isLoggingIn || lockoutInfo?.isLocked}
                        value={pin}
                        onChange={(e) => {
                          setPin(e.target.value.replace(/\D/g, ''));
                          setLoginError('');
                        }}
                        placeholder="••••"
                        className="w-full pl-10 pr-10 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold tracking-widest focus:outline-none focus:border-black focus:bg-white transition-all disabled:opacity-50"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3 top-2.5 text-slate-400 hover:text-black cursor-pointer"
                      >
                        {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  </div>

                  {/* Keypad for Quick Mobile / Touch Entry */}
                  <div className="pt-1">
                    <div className="grid grid-cols-3 gap-1.5">
                      {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((num) => (
                        <button
                          key={num}
                          type="button"
                          disabled={isLoggingIn || lockoutInfo?.isLocked}
                          onClick={() => {
                            if (pin.length < 6) setPin(prev => prev + num);
                            setLoginError('');
                          }}
                          className="h-10 w-full text-base font-bold rounded-xl bg-slate-50 hover:bg-slate-100 active:scale-95 flex items-center justify-center transition-all cursor-pointer text-slate-800 disabled:opacity-40"
                        >
                          {num}
                        </button>
                      ))}
                      <button 
                        type="button"
                        disabled={isLoggingIn || lockoutInfo?.isLocked}
                        onClick={() => {
                          setPin(prev => prev.slice(0, -1));
                          setLoginError('');
                        }}
                        className="h-10 w-full text-[10px] font-bold rounded-xl bg-slate-50 hover:bg-slate-100 flex items-center justify-center transition-all text-slate-400 uppercase tracking-wider cursor-pointer disabled:opacity-40"
                      >
                        Borrar
                      </button>
                      <button
                        type="button"
                        disabled={isLoggingIn || lockoutInfo?.isLocked}
                        onClick={() => {
                          if (pin.length < 6) setPin(prev => prev + '0');
                          setLoginError('');
                        }}
                        className="h-10 w-full text-base font-bold rounded-xl bg-slate-50 hover:bg-slate-100 active:scale-95 flex items-center justify-center transition-all cursor-pointer text-slate-800 disabled:opacity-40"
                      >
                        0
                      </button>
                      <button
                        type="button"
                        disabled={isLoggingIn || lockoutInfo?.isLocked}
                        onClick={() => {
                          setPin('');
                          setLoginError('');
                        }}
                        className="h-10 w-full text-[10px] font-bold rounded-xl bg-slate-50 hover:bg-slate-100 flex items-center justify-center transition-all text-slate-400 uppercase tracking-wider cursor-pointer disabled:opacity-40"
                      >
                        Limpiar
                      </button>
                    </div>
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setStaffAuthStep(1);
                        setPin('');
                        setLoginError('');
                      }}
                      className="px-3.5 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-all cursor-pointer shrink-0"
                    >
                      Atrás
                    </button>

                    <button
                      type="submit"
                      disabled={isLoggingIn || lockoutInfo?.isLocked || pin.length < 4}
                      style={{ backgroundColor: brandColor, color: '#ffffff' }}
                      className="flex-1 py-3 text-white rounded-xl text-xs font-black transition-all flex items-center justify-center gap-2 cursor-pointer shadow-md hover:scale-[1.01] active:scale-98 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      {isLoggingIn ? (
                        <>
                          <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                          <span>Verificando Credenciales...</span>
                        </>
                      ) : (
                        <>
                          <KeyRound size={15} />
                          <span>Iniciar Sesión</span>
                        </>
                      )}
                    </button>
                  </div>
                </form>
              )}

              <div className="text-center text-[10px] text-slate-400 mt-4 pt-3 border-t border-slate-100 flex items-center justify-center gap-1.5">
                <Lock size={11} className="text-slate-400" />
                <span>Validado y auditado por RestoFlow Security Kernel</span>
              </div>
          </div>
        </motion.div>
      )}

      {/* PLATILLO DETAIL INLINE VIEW */}
      {!submittedVoucher && !qrPreBillData && !sharingItem && !isStaffLoginOpen && !isOrdering && !isCartOpen && !(isTrackerDrawerOpen && trackedSession) && selectedItem && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-2xl mx-auto space-y-5 pb-10"
        >
          <div className="flex items-center justify-between gap-4 bg-white px-5 py-4 rounded-2xl border border-slate-200/80 shadow-xs text-slate-900">
            <button
              type="button"
              onClick={() => { setSelectedItem(null); setSelectedVariant(null); }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-colors cursor-pointer"
            >
              <ArrowLeft size={14} /> Volver al Menú
            </button>
            <span className="text-[11px] font-black uppercase tracking-widest text-slate-500">
              {selectedItem.category}
            </span>
          </div>

          <div className="bg-white rounded-3xl border border-slate-200/80 overflow-hidden text-slate-900">
            <div className="relative h-56 sm:h-72 w-full bg-slate-100">
              <img 
                src={resolveMenuItemImage(selectedItem)} 
                alt={selectedItem.name} 
                className="w-full h-full object-cover"
              />
            </div>

            <div className="p-5 sm:p-8">
                <div className="mb-4">
                  <h3 className="text-2xl font-black text-slate-900 tracking-tight leading-tight">
                    {selectedItem.name}
                  </h3>
                  
                  {/* Prices */}
                  {(() => {
                    const liveCustomPrice = (selectedItem.isCustomizable && selectedItem.customGroups)
                      ? selectedItem.customGroups.reduce((acc, grp) => {
                          const ids = selectedCustomChoices[grp.id] || [];
                          return acc + ids.reduce((s, id) => {
                            const opt = grp.options.find(o => o.id === id);
                            return s + (opt ? Number(opt.price) || 0 : 0);
                          }, 0);
                        }, 0)
                      : 0;
                    const liveUnitPrice = (selectedVariant ? selectedVariant.price : selectedItem.price) + liveCustomPrice;
                    return (
                      <div className="flex items-baseline gap-3 mt-2 flex-wrap">
                        <span className="font-black text-2xl text-black">
                          {formatPrice(liveUnitPrice)}
                        </span>
                        <span className="text-sm text-slate-400 font-semibold">
                          {formatBs(toBolivares(liveUnitPrice))}
                        </span>
                        {selectedVariant && (
                          <span className="text-[11px] font-black text-indigo-700 bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 rounded-lg">
                            Opción: {selectedVariant.name}
                          </span>
                        )}
                        {selectedItem.isCustomizable && selectedItem.customGroups && selectedItem.customGroups.length > 0 && (
                          <span className="text-[11px] font-black text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-lg">
                            🛠️ Armable
                          </span>
                        )}
                      </div>
                    );
                  })()}
                </div>

                {/* Custom category-based Description */}
                <p className="text-slate-500 text-sm leading-relaxed mb-6">
                  {(() => {
                    const cat = selectedItem.category?.toLowerCase() || '';
                    if (cat.includes('burg') || cat.includes('hambur')) {
                      return 'Exquisita hamburguesa gourmet preparada al momento con carne de res premium seleccionada, queso cheddar fundido, lechuga fresca, tomates jugosos y nuestra exclusiva salsa de la casa, todo abrazado por un esponjoso pan brioche tostado con mantequilla.';
                    }
                    if (cat.includes('bebi') || cat.includes('soda') || cat.includes('refr')) {
                      return 'Refrescante bebida servida bien fría con hielo y rodaja de limón. El acompañante idóneo para realzar cada uno de los sabores de tu comida favorita en un día caluroso.';
                    }
                    if (cat.includes('postre') || cat.includes('dulce') || cat.includes('helado')) {
                      return 'Un deleite dulce para cerrar con broche de oro. Preparado de manera totalmente artesanal por nuestros maestros reposteros, combinando texturas suaves y sabores irresistibles.';
                    }
                    if (cat.includes('entr') || cat.includes('snack') || cat.includes('papa')) {
                      return 'El acompañamiento perfecto para picar solo o compartir. Crujiente, dorado a la perfección en aceite limpio y sazonado con nuestra mezcla secreta de especias de la casa.';
                    }
                    return 'Una magnífica creación culinaria de nuestra cocina autor, preparada cuidadosamente por el chef del día empleando ingredientes frescos, locales y de la más alta calidad para garantizar un sabor extraordinario e inolvidable.';
                  })()}
                </p>

                {/* Availability Warning Notice */}
                {(() => {
                  const { isAvailable, timingLabel } = getMenuItemAvailability(selectedItem);
                  if (!isRestaurantOpen) {
                    return (
                      <div className="mb-6 bg-rose-50 border border-rose-100 rounded-2xl p-4 flex items-start gap-3 text-rose-950">
                        <span className="text-lg">🕒</span>
                        <p className="text-xs font-semibold leading-relaxed">
                          La tienda está cerrada en este momento. Los pedidos están inhabilitados.
                        </p>
                      </div>
                    );
                  }
                  if (!isAvailable) {
                    return (
                      <div className="mb-6 bg-rose-50 border border-rose-100 rounded-2xl p-4 flex items-start gap-3 text-rose-950">
                        <span className="text-lg">⏳</span>
                        <p className="text-xs font-semibold leading-relaxed">
                          Este platillo solo está disponible en horario de: <strong className="font-bold">{timingLabel || 'Especial'}</strong>. No se puede ordenar en este momento.
                        </p>
                      </div>
                    );
                  }
                  return null;
                })()}

                {/* Selección de Variantes (Tamaños / Proteínas) */}
                {selectedItem.variants && selectedItem.variants.length > 0 && (
                  <div className="mb-6 p-4 bg-indigo-50/60 border border-indigo-200/80 rounded-2xl">
                    <div className="flex items-center justify-between mb-2">
                      <h5 className="font-black text-xs text-indigo-950 uppercase tracking-wider flex items-center gap-1.5">
                        <span>📏</span> Tamaño / Opción del Platillo
                      </h5>
                      <span className="text-[10px] font-black text-indigo-700 bg-indigo-100 px-2 py-0.5 rounded-full">
                        {selectedItem.variants.length} opciones
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-500 mb-3">
                      Elige tu opción preferida para actualizar el precio exacto:
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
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
                            className={`flex items-center justify-between p-3 rounded-xl border-2 text-left transition-all ${
                              variantOut
                                ? 'bg-slate-100 border-slate-200 text-slate-400 opacity-60 cursor-not-allowed'
                                : isSelected
                                  ? 'bg-indigo-600 border-indigo-600 text-white shadow-md cursor-pointer'
                                  : 'bg-white border-indigo-100 text-slate-800 hover:border-indigo-300 cursor-pointer'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0 pr-2">
                              <div className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                                isSelected ? 'border-white bg-white' : 'border-slate-300 bg-white'
                              }`}>
                                {isSelected && <div className="w-2 h-2 rounded-full bg-indigo-600" />}
                              </div>
                              <div className="min-w-0">
                                <span className={`block text-xs font-black truncate ${isSelected ? 'text-white' : 'text-slate-900'}`}>
                                  {v.name}
                                </span>
                                {variantOut ? (
                                  <span className="text-[9px] font-bold text-rose-500 block">Agotado</span>
                                ) : variantStock.status === 'low_stock' ? (
                                  <span className={`text-[9px] font-bold block ${isSelected ? 'text-amber-200' : 'text-amber-600'}`}>
                                    {variantStock.text}
                                  </span>
                                ) : null}
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <span className={`font-mono text-xs font-black block ${isSelected ? 'text-white' : 'text-indigo-700'}`}>
                                {formatPrice(v.price)}
                              </span>
                              <span className={`font-mono text-[9px] block ${isSelected ? 'text-indigo-100' : 'text-slate-400'}`}>
                                {formatBs(toBolivares(v.price))}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Plato Armable: Pasos de Elección */}
                {selectedItem.isCustomizable && selectedItem.customGroups && selectedItem.customGroups.length > 0 && (
                  <div className="mb-6 space-y-4">
                    <div className="p-3 bg-emerald-50 border border-emerald-200/80 rounded-2xl flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="text-base">🛠️</span>
                        <div>
                          <span className="text-xs font-black text-emerald-950 uppercase tracking-wider block">
                            Plato Armable a tu Gusto
                          </span>
                          <span className="text-[10px] text-emerald-800">
                            Completa los {selectedItem.customGroups.length} pasos de selección para tu preparación.
                          </span>
                        </div>
                      </div>
                      <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-emerald-200 text-emerald-900">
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
                              : 'bg-emerald-50/30 border-emerald-300'
                          }`}
                        >
                          {/* Group header */}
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
                              {selectedIds.length} de {minReq === maxPerm ? `${minReq}` : `${minReq}-${maxPerm}`} elegidos
                            </span>
                          </div>

                          <p className="text-[10px] text-slate-500 mb-3">
                            {minReq === maxPerm
                              ? `Elige exactamente ${minReq} opción(es):`
                              : `Elige mínimo ${minReq} y hasta ${maxPerm} opción(es):`}
                          </p>

                          {/* Options grid */}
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

                {/* Personalizar Platillo */}
                {(() => {
                  const effectiveRecipe = getEffectiveRecipeForVariant(selectedItem, selectedVariant);
                  if (!effectiveRecipe || effectiveRecipe.length === 0) return null;
                  return (
                    <div className="mb-6 p-4 bg-slate-50 border border-slate-100/60 rounded-2xl">
                      <h5 className="font-bold text-xs text-slate-800 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                        <span>🍔</span> Personalizar ingredientes
                      </h5>
                      <p className="text-[10px] text-slate-400 mb-3">
                        Quita los ingredientes que no desees en tu preparación:
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        {effectiveRecipe.map((ri) => {
                          const ing = ingredients.find(i => i.id === ri.ingredientId);
                          if (!ing) return null;
                          const isExcluded = excludedIds.includes(ri.ingredientId);
                          return (
                            <label 
                              key={ri.ingredientId} 
                              className={`flex items-center gap-2 p-2 rounded-xl border cursor-pointer select-none transition-all ${
                                isExcluded 
                                  ? 'bg-rose-50/40 border-rose-100 text-slate-400 line-through' 
                                  : 'bg-white border-slate-100 text-slate-700 hover:bg-slate-50'
                              }`}
                            >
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
                                className="accent-black rounded border-slate-300 w-3.5 h-3.5"
                              />
                              <span className="text-xs font-semibold">{ing.name}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

                {/* Ingredientes Extras */}
                {selectedItem.extras && selectedItem.extras.length > 0 && (
                  <div className="mb-6 p-4 bg-indigo-50/30 border border-indigo-100/50 rounded-2xl">
                    <h5 className="font-bold text-xs text-indigo-950 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                      <span>🧀</span> Agregar Adicionales / Extras
                    </h5>
                    <p className="text-[10px] text-slate-400 mb-3">
                      Añade extras deliciosos a tu plato (el costo se sumará al total):
                    </p>
                    <div className="grid grid-cols-1 gap-2">
                      {selectedItem.extras.map((extra, idx) => {
                        const isSelected = selectedExtras.some(e => e.name === extra.name);
                        return (
                          <label 
                            key={idx} 
                            className={`flex items-center justify-between p-2.5 rounded-xl border cursor-pointer select-none transition-all ${
                              isSelected 
                                ? 'bg-indigo-50 border-indigo-200 text-indigo-950 shadow-sm font-bold' 
                                : 'bg-white border-slate-100 text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <div className="flex items-center gap-2">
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
                                className="accent-indigo-600 rounded border-indigo-300 w-3.5 h-3.5"
                              />
                              <span className="text-xs">{extra.name}</span>
                            </div>
                            <div className="text-right shrink-0">
                              <span className="text-xs font-black text-indigo-600 bg-indigo-50/50 px-2 py-0.5 rounded-lg border border-indigo-100/40 block">
                                +{formatPrice(extra.price)}
                              </span>
                              <span className="text-[10px] font-bold text-slate-400 font-mono block mt-0.5">
                                +{formatBs(toBolivares(extra.price))}
                              </span>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Extra note textarea */}
                <div className="mb-6">
                  <label className="block text-xs font-bold text-slate-800 uppercase tracking-wider mb-2">
                    ✍️ Nota o Instrucción especial
                  </label>
                  <textarea
                    value={extraNote}
                    onChange={(e) => setExtraNote(e.target.value)}
                    placeholder="Ej: Sin cebolla, aderezo aparte, bien tostado..."
                    className="w-full bg-slate-50 border border-slate-200/80 rounded-2xl p-3 text-xs font-medium outline-none focus:border-black resize-none h-16 transition-colors"
                  />
                </div>

                {/* Highlights Icons bar */}
                <div className="grid grid-cols-3 gap-3 p-4 bg-slate-50 rounded-2xl mb-8 text-center text-slate-500 text-xs font-semibold">
                  <div className="flex flex-col items-center justify-center gap-1">
                    <Sparkles size={16} className="text-yellow-500 fill-yellow-500/10" />
                    <span>Premium</span>
                  </div>
                  <div className="flex flex-col items-center justify-center gap-1 border-x border-slate-200">
                    <Clock size={16} className="text-sky-500" />
                    <span>Fresco</span>
                  </div>
                  <div className="flex flex-col items-center justify-center gap-1">
                    <Info size={16} className="text-emerald-500" />
                    <span>Artesanal</span>
                  </div>
                </div>

              </div>

              <div className="p-4 sm:p-6 bg-slate-50 border-t border-slate-200 flex flex-row items-center justify-between gap-3">
                  {/* Quantity controls */}
                  <div className="flex items-center gap-1.5 sm:gap-2 bg-slate-100 rounded-2xl p-1 shrink-0">
                    <button 
                      disabled={!getMenuItemAvailability(selectedItem).isAvailable || !isRestaurantOpen}
                      onClick={() => setModalQty(prev => Math.max(1, prev - 1))}
                      className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-white flex items-center justify-center hover:bg-slate-50 active:scale-95 transition-all text-slate-700 shadow-xs border border-slate-200/60 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <Minus size={15} />
                    </button>
                    <span className="font-black text-sm sm:text-base w-7 sm:w-8 text-center select-none">
                      {modalQty}
                    </span>
                    <button 
                      disabled={!getMenuItemAvailability(selectedItem).isAvailable || !isRestaurantOpen}
                      onClick={() => setModalQty(prev => prev + 1)}
                      className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-white flex items-center justify-center hover:bg-slate-50 active:scale-95 transition-all text-slate-700 shadow-xs border border-slate-200/60 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <Plus size={15} />
                    </button>
                  </div>

                  {/* Share button */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSharingItem(selectedItem);
                    }}
                    title="Compartir plato"
                    className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center shrink-0 shadow-2xs transition-all active:scale-95 cursor-pointer"
                  >
                    <Share2 size={18} />
                  </button>

                  {/* Add with custom Qty button */}
                  {(() => {
                    const activeStock = selectedVariant
                      ? getVariantStockAlert(selectedItem, selectedVariant, ingredients)
                      : getMenuItemStockAlert(selectedItem, ingredients);
                    const variantOut = activeStock.status === 'out_of_stock';

                    // Check custom groups completeness
                    let missingCustomGroup: string | null = null;
                    if (selectedItem.isCustomizable && selectedItem.customGroups) {
                      for (const grp of selectedItem.customGroups) {
                        const count = (selectedCustomChoices[grp.id] || []).length;
                        if (count < (grp.min || 0)) {
                          missingCustomGroup = grp.name;
                          break;
                        }
                      }
                    }

                    const resolvedCustomOptions: SelectedCustomOption[] = [];
                    if (selectedItem.isCustomizable && selectedItem.customGroups) {
                      selectedItem.customGroups.forEach(grp => {
                        const ids = selectedCustomChoices[grp.id] || [];
                        ids.forEach(id => {
                          const opt = grp.options.find(o => o.id === id);
                          if (opt) {
                            resolvedCustomOptions.push({
                              groupId: grp.id,
                              groupName: grp.name,
                              optionId: opt.id,
                              name: opt.name,
                              price: Number(opt.price || 0),
                              ...(opt.ingredientId ? { ingredientId: opt.ingredientId } : {}),
                              ...(opt.quantity !== undefined && opt.quantity !== null ? { quantity: Number(opt.quantity) } : {})
                            });
                          }
                        });
                      });
                    }

                    const isCustomIncomplete = Boolean(missingCustomGroup);
                    const isDisabled = !getMenuItemAvailability(selectedItem).isAvailable || !isRestaurantOpen || variantOut || isCustomIncomplete || (qrTable !== null && settings?.qrOrderingEnabled === false);

                    return (
                      <button 
                        disabled={isDisabled}
                        onClick={() => {
                          const finalExclusions = excludedIds.map(id => ingredients.find(ing => ing.id === id)?.name).filter(Boolean);
                          const exclusionsText = finalExclusions.length > 0 ? `SIN: ${finalExclusions.join(', ')}` : '';
                          const finalNote = [exclusionsText, extraNote.trim()].filter(Boolean).join(' | ');

                          addToCart(selectedItem, modalQty, finalNote, excludedIds, selectedExtras, selectedVariant, resolvedCustomOptions);
                          setSelectedItem(null);
                          setSelectedVariant(null);
                          setSelectedCustomChoices({});
                        }}
                        style={isDisabled ? undefined : { backgroundColor: brandColor, color: '#ffffff' }}
                        className={`flex-1 rounded-2xl py-3.5 px-4 font-black text-xs sm:text-sm flex items-center justify-center gap-2 transition-transform hover:scale-[1.01] shadow-lg cursor-pointer ${
                          isDisabled
                            ? 'bg-slate-200 text-slate-400 cursor-not-allowed shadow-none'
                            : 'text-white shadow-xs'
                        }`}
                      >
                        <ShoppingBag size={16} />
                        <span className="truncate">
                          {!isRestaurantOpen 
                            ? 'Tienda Cerrada' 
                            : variantOut
                              ? 'Variante Agotada'
                              : isCustomIncomplete
                                ? `Elige ${missingCustomGroup}`
                                : !getMenuItemAvailability(selectedItem).isAvailable 
                                  ? 'Inactivo por Horario' 
                                  : (qrTable !== null && settings?.qrOrderingEnabled === false)
                                    ? 'Pedidos Inhabilitados'
                                    : 'Agregar al Pedido'}
                        </span>
                        {!isDisabled && (
                          <>
                            <span className="opacity-40 font-normal">|</span>
                            <span>{formatPrice(getCartEntryPrice({ item: selectedItem, selectedExtras, selectedVariant: selectedVariant || undefined, selectedCustomOptions: resolvedCustomOptions }) * modalQty)}</span>
                          </>
                        )}
                      </button>
                    );
                  })()}
              </div>
          </div>
        </motion.div>
      )}

      {/* SHARE DISH INLINE VIEW */}
      {!submittedVoucher && !qrPreBillData && sharingItem && (
        <ShareDishModal
          item={sharingItem}
          isOpen={!!sharingItem}
          onClose={() => setSharingItem(null)}
          restaurantName={settings?.restaurantName}
          slogan={settings?.slogan}
          logoUrl={settings?.logoUrl}
        />
      )}

      {/* TRACKING INLINE VIEW */}
      {!submittedVoucher && !qrPreBillData && !sharingItem && !isStaffLoginOpen && !isOrdering && !isCartOpen && isTrackerDrawerOpen && trackedSession && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-2xl mx-auto space-y-5 pb-10 text-slate-900"
        >
          <div className="flex items-center justify-between gap-4 bg-white px-5 py-4 rounded-2xl border border-slate-200/80 shadow-xs">
            <button
              type="button"
              onClick={() => {
                if (trackedSession && (trackedSession.status === 'completed' || trackedSession.status === 'closed')) {
                  localStorage.removeItem('tracked_delivery_session_id');
                  setTrackedSessionId(null);
                  setTrackedSession(null);
                }
                setIsTrackerDrawerOpen(false);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-colors cursor-pointer"
            >
              <ArrowLeft size={14} /> Volver
            </button>
            <span className="text-[10px] font-bold text-indigo-600 uppercase tracking-widest bg-indigo-50 px-2.5 py-1 rounded-full">
              Sincronizado en Vivo
            </span>
          </div>

          <div className="bg-white rounded-3xl border border-slate-200/80 p-5 sm:p-8 flex flex-col justify-between">
              <div className="mb-6">
                <h3 className="font-bold text-xl">Seguimiento de tu Pedido</h3>
                <p className="text-xs text-slate-400 mt-1">
                  Cliente: <span className="font-semibold text-slate-700">{trackedSession.customerName}</span> | Método: <span className="font-bold uppercase text-slate-700">{trackedSession.deliveryType === 'delivery' ? '🛵 Delivery' : '🛍️ Pick Up'}</span>
                </p>
              </div>

              {/* Progress Steps */}
              <div className="space-y-6 relative before:absolute before:left-[17px] before:top-2 before:bottom-2 before:w-[2px] before:bg-slate-100 mb-8">
                {/* Step 1: Verification */}
                <div className="flex items-start gap-4 relative">
                  <div className={`w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold transition-colors z-10 ${
                    getTrackerStep() >= 1 ? 'bg-black text-white' : 'bg-slate-100 text-slate-400'
                  }`}>
                    {getTrackerStep() > 1 ? <Check size={16} /> : '1'}
                  </div>
                  <div>
                    <h4 className="font-bold text-sm">Validación del Pago</h4>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {trackedSession.paymentStatus === 'pending_validation' 
                        ? 'Esperando verificación de la transacción (Finanzas/Caja)...' 
                        : 'Pago verificado correctamente.'}
                    </p>
                    {trackedSession.paymentMethod !== 'cash' && (
                      <span className="inline-block mt-1 font-mono text-[10px] text-slate-400 bg-slate-50 px-2 py-0.5 rounded border border-slate-100">
                        Ref: {trackedSession.paymentReference || 'N/A'}
                      </span>
                    )}
                  </div>
                </div>

                {/* Step 2: Preparation */}
                <div className="flex items-start gap-4 relative">
                  <div className={`w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold transition-colors z-10 ${
                    getTrackerStep() >= 2 ? 'bg-black text-white' : 'bg-slate-100 text-slate-400'
                  }`}>
                    {getTrackerStep() > 2 ? <Check size={16} /> : '2'}
                  </div>
                  <div>
                    <h4 className="font-bold text-sm">En Preparación</h4>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {getTrackerStep() === 2 
                        ? 'El chef y equipo de cocina están preparando tus platos favoritos...' 
                        : getTrackerStep() > 2 
                          ? 'Platos preparados con éxito.' 
                          : 'Pendiente de validación de pago.'}
                    </p>
                  </div>
                </div>

                {/* Step 3: Ready for delivery */}
                <div className="flex items-start gap-4 relative">
                  <div className={`w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold transition-colors z-10 ${
                    getTrackerStep() >= 3 ? 'bg-black text-white' : 'bg-slate-100 text-slate-400'
                  }`}>
                    {getTrackerStep() > 3 ? <Check size={16} /> : '3'}
                  </div>
                  <div>
                    <h4 className="font-bold text-sm">
                      {trackedSession.deliveryType === 'delivery' ? 'Listo para Reparto / Delivery' : 'Listo para Retiro (Pick Up)'}
                    </h4>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {getTrackerStep() === 3 
                        ? (trackedSession.deliveryType === 'delivery' ? '¡Tu pedido ya está en camino a tu destino!' : '¡Tu pedido ya está empaquetado y listo para que pases a retirar!')
                        : getTrackerStep() > 3 
                          ? 'Pedido entregado.' 
                          : 'Preparando platos...'}
                    </p>
                  </div>
                </div>

                {/* Step 4: Completed */}
                <div className="flex items-start gap-4 relative">
                  <div className={`w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold transition-colors z-10 ${
                    getTrackerStep() >= 4 ? 'bg-emerald-500 text-white' : 'bg-slate-100 text-slate-400'
                  }`}>
                    {getTrackerStep() >= 4 ? <CheckCircle2 size={16} /> : '4'}
                  </div>
                  <div>
                    <h4 className="font-bold text-sm">Entregado / Finalizado</h4>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {getTrackerStep() >= 4 
                        ? '¡Que disfrutes tu comida! Gracias por preferir BistroFlow.' 
                        : (trackedSession.deliveryType === 'delivery' ? 'En camino al destino.' : 'Pendiente de entrega/retiro.')}
                    </p>
                  </div>
                </div>
              </div>

              {/* Order Items Summary in Tracker */}
              {trackedOrders.length > 0 && (
                <div className="mb-6 bg-slate-50 border border-slate-100 rounded-2xl p-4">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-2">
                    Detalle del Pedido ({trackedOrders.length} {trackedOrders.length === 1 ? 'platillo' : 'platillos'})
                  </span>
                  <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                    {trackedOrders.map((order, idx) => {
                      let itemBadge = { text: 'En Espera', color: 'bg-slate-100 text-slate-600 border-slate-200' };
                      if (order.status === 'pending' || order.status === 'preparing') {
                        itemBadge = { text: '🍳 En Cocina', color: 'bg-amber-100 text-amber-800 border-amber-200' };
                      } else if (order.status === 'ready') {
                        itemBadge = { text: '🔔 ¡Listo!', color: 'bg-emerald-100 text-emerald-800 border-emerald-200 animate-pulse' };
                      } else if (order.status === 'delivered') {
                        itemBadge = { text: '✅ Entregado', color: 'bg-indigo-100 text-indigo-800 border-indigo-200' };
                      }
                      return (
                        <div key={order.id || idx} className="flex justify-between items-center text-xs bg-white p-2.5 rounded-xl border border-slate-100 shadow-2xs">
                          <span className="font-semibold text-slate-800">{order.quantity}x {order.itemName}</span>
                          <span className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${itemBadge.color}`}>
                            {itemBadge.text}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Reset tracker if finished, or allow hide */}
              <div className="flex gap-3">
                <button 
                  onClick={() => {
                    if (trackedSession && (trackedSession.status === 'completed' || trackedSession.status === 'closed')) {
                      localStorage.removeItem('tracked_delivery_session_id');
                      setTrackedSessionId(null);
                      setTrackedSession(null);
                    }
                    setIsTrackerDrawerOpen(false);
                  }}
                  className="flex-1 py-3.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold uppercase tracking-wider transition-colors"
                >
                  Seguir Navegando
                </button>
                
                {confirmUnlinkTracker ? (
                  <button
                    type="button"
                    onClick={() => {
                      localStorage.removeItem('tracked_delivery_session_id');
                      setTrackedSessionId(null);
                      setConfirmUnlinkTracker(false);
                      setIsTrackerDrawerOpen(false);
                    }}
                    className="px-4 py-3.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-colors cursor-pointer"
                  >
                    Confirmar
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmUnlinkTracker(true)}
                    className="px-4 py-3.5 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-xl text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer"
                  >
                    Desvincular
                  </button>
                )}
              </div>
          </div>
        </motion.div>
      )}

      {/* QR TABLE PRE-CUENTA INLINE VIEW (NO PAGADO) */}
      {!submittedVoucher && qrPreBillData && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-lg mx-auto space-y-5 pb-10"
        >
          <div className="flex items-center justify-between gap-4 bg-white px-5 py-3.5 rounded-2xl border border-slate-200/80 shadow-xs text-slate-900 print:hidden">
            <button
              type="button"
              onClick={() => setQrPreBillData(null)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-colors cursor-pointer"
            >
              <ArrowLeft size={14} /> Volver al Menú
            </button>
            <span className="text-xs font-extrabold uppercase tracking-wider text-amber-700">
              Pre-Cuenta • Pendiente por Pagar
            </span>
          </div>

          <ThermalReceiptTicket
            data={qrPreBillData}
            settings={settings}
            exchangeRate={currentRateBs}
            onClose={() => setQrPreBillData(null)}
          />
        </motion.div>
      )}

      {/* COMPROBANTE / VOUCHER SUCCESS INLINE VIEW (DELIVERY & PICKUP) */}
      {submittedVoucher && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-lg mx-auto space-y-5 pb-10"
        >
          <div className="flex items-center justify-between gap-4 bg-white px-5 py-3.5 rounded-2xl border border-slate-200/80 shadow-xs text-slate-900 print:hidden">
            <button
              type="button"
              onClick={() => setSubmittedVoucher(null)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-colors cursor-pointer"
            >
              <ArrowLeft size={14} /> Volver al Menú
            </button>
            <span className="text-xs font-extrabold uppercase tracking-wider text-emerald-700">Comprobante de Pedido</span>
          </div>

          <ThermalReceiptTicket
            data={{
              id: submittedVoucher.id,
              timestamp: submittedVoucher.timestamp,
              customerName: submittedVoucher.customerName,
              customerPhone: submittedVoucher.customerPhone,
              customerAddress: submittedVoucher.customerAddress,
              deliveryType: submittedVoucher.deliveryType,
              deliveryZoneName: submittedVoucher.deliveryZoneName,
              deliveryFee: submittedVoucher.deliveryFee,
              deliveryReference: submittedVoucher.deliveryReference,
              whatsappLocation: submittedVoucher.whatsappLocation,
              items: submittedVoucher.items,
              subtotalAmount: submittedVoucher.subtotalAmount,
              totalAmount: submittedVoucher.totalAmount,
              paymentMethod: submittedVoucher.paymentMethod,
              paymentCurrency: submittedVoucher.paymentCurrency,
              amountCOP: submittedVoucher.amountCOP,
              copRateUsed: submittedVoucher.copRateUsed,
              paymentReference: submittedVoucher.paymentReference
            }}
            settings={settings}
            exchangeRate={currentRateBs}
            onClose={() => setSubmittedVoucher(null)}
          />
        </motion.div>
      )}
      </main>

      {isZonesModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setIsZonesModalOpen(false)}
        >
          <div
            className="bg-white text-slate-900 rounded-3xl shadow-2xl max-w-md w-full overflow-hidden border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 border-b border-slate-100 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
                  <MapPin size={18} />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900">Zonas de Envío</h3>
                  <p className="text-[11px] text-slate-500">Selecciona tu zona para calcular el delivery</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsZonesModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-600 cursor-pointer"
                aria-label="Cerrar zonas de envío"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-4 space-y-2 max-h-[60vh] overflow-y-auto">
              {deliveryZones.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-6">No hay zonas de envío configuradas.</p>
              ) : (
                deliveryZones.map((zone: any) => {
                  const isActiveZone = (selectedZoneId || deliveryZones[0]?.id) === zone.id;
                  return (
                    <button
                      key={zone.id}
                      type="button"
                      onClick={() => {
                        setSelectedZoneId(zone.id);
                        setDeliveryType('delivery');
                        setIsZonesModalOpen(false);
                      }}
                      className={`w-full p-3.5 rounded-2xl border text-left flex items-center justify-between gap-3 transition-all cursor-pointer ${
                        isActiveZone
                          ? 'bg-amber-50 border-amber-400 ring-1 ring-amber-300'
                          : 'bg-slate-50 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <div className="min-w-0">
                        <span className="text-xs font-black text-slate-900 block truncate">
                          {zone.name}
                        </span>
                        {zone.description && (
                          <span className="text-[10px] text-slate-500 block truncate">{zone.description}</span>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        <span className="text-xs font-black font-mono text-slate-900 block">
                          {formatPrice(zone.priceUSD || 0)}
                        </span>
                        <span className="text-[10px] font-bold font-mono text-slate-500 block">
                          {formatBs(toBolivares(zone.priceUSD || 0))}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            <div className="p-4 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setDeliveryType('pickup');
                  setIsZonesModalOpen(false);
                }}
                className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer"
              >
                Retirar en local (Gratis)
              </button>
              <button
                type="button"
                onClick={() => setIsZonesModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-xs font-black text-white cursor-pointer"
              >
                Listo
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
