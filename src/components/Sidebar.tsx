import React, { useState, useEffect } from 'react';
import { 
  LayoutDashboard,
  Store,
  ChefHat,
  Package,
  Truck,
  Users,
  MessageSquare,
  Wallet,
  Coins,
  DollarSign,
  UserCheck,
  ShieldCheck,
  User,
  Clock,
  TrendingUp,
  Sparkles,
  Settings,
  Volume2,
  VolumeX,
  LogOut,
  ChevronLeft,
  ChevronRight,
  Flame,
  Terminal,
  UtensilsCrossed,
  Plus,
  X,
  Grid,
  LayoutGrid
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { collection, onSnapshot, query, where, collectionGroup } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { Role, APP_VERSION } from '../types';
import { playSuccessSound } from '../lib/audio';
import { useRestaurantData } from '../hooks/useRestaurantData';

interface SidebarProps {
  role: Role;
  onLogout: () => void;
  activeView: string;
  onViewChange: (view: string) => void;
  restaurantName?: string;
  logoUrl?: string;
  slogan?: string;
  hasActiveClockIn?: boolean;
}

export default function Sidebar({ 
  role, 
  onLogout, 
  activeView, 
  onViewChange, 
  restaurantName = 'BistroFlow',
  logoUrl,
  slogan = 'SISTEMA GASTRONÓMICO & POS',
  hasActiveClockIn 
}: SidebarProps) {
  const [isCollapsed, setIsCollapsed] = useState(() => {
    return localStorage.getItem('sidebar_collapsed') === 'true';
  });

  // Sound state
  const [soundEnabled, setSoundEnabled] = useState(() => {
    return localStorage.getItem('notif_sound_enabled') !== 'false';
  });

  const [isInsideTable, setIsInsideTable] = useState(false);
  const [isMobileMoreOpen, setIsMobileMoreOpen] = useState(false);

  useEffect(() => {
    setIsMobileMoreOpen(false);
  }, [activeView]);

  // Hide mobile bottom navigation bar when inside a table comanda modal
  useEffect(() => {
    const handleTableModal = (e: any) => {
      setIsInsideTable(!!e.detail?.isOpen);
    };
    window.addEventListener('table_modal_state', handleTableModal);
    return () => window.removeEventListener('table_modal_state', handleTableModal);
  }, []);

  // Alert Badge states
  const [tableWaitingBillCount, setTableWaitingBillCount] = useState(0);
  const [cajaPendingCount, setCajaPendingCount] = useState(0);
  const [kitchenActiveCount, setKitchenActiveCount] = useState(0);
  const [chatMessagesCount, setChatMessagesCount] = useState(0);
  const [lowStockCount, setLowStockCount] = useState(0);
  const [pendingDeliveriesCount, setPendingDeliveriesCount] = useState(0);

  // Update chat read timestamp when entering chat view
  useEffect(() => {
    if (activeView === 'chat') {
      localStorage.setItem('last_chat_read_time', new Date().toISOString());
      setChatMessagesCount(0);
    }
  }, [activeView]);

  useEffect(() => {
    // 1. Tables waiting for bill
    const unsubTables = onSnapshot(
      query(collection(db, 'tables'), where('status', '==', 'waiting_bill')),
      (snap) => {
        setTableWaitingBillCount(snap.size);
      },
      () => {}
    );

    // 2. Active & open sessions with pending payment validations & delivery count
    const unsubSessions = onSnapshot(
      query(collection(db, 'sessions'), where('status', '!=', 'completed')),
      (snap) => {
        const openSessions = snap.docs.map(d => d.data());
        const activeOnly = openSessions.filter(s => s.status === 'active');
        const pendingVal = activeOnly.filter(s => s.paymentStatus === 'pending_validation' || s.paymentStatus === 'pending_credit_approval');
        setCajaPendingCount(pendingVal.length);

        const pendingDeliv = activeOnly.filter(s => {
          if (s.deliveryStatus === 'delivered' || s.deliveryStatus === 'cancelled') return false;
          const dType = String(s.deliveryType || '').toLowerCase();
          const sType = String(s.type || '').toLowerCase();
          const addr = String(s.customerAddress || '').toLowerCase();
          if (
            dType === 'pickup' ||
            dType === 'takeout' ||
            dType === 'dinein' ||
            sType === 'pickup' ||
            sType === 'takeout' ||
            sType === 'dinein' ||
            addr.includes('retiro en local') ||
            addr.includes('pick up')
          ) {
            return false;
          }
          const isDeliv =
            dType === 'delivery' ||
            sType === 'delivery' ||
            s.tableId === 'delivery' ||
            (typeof s.tableId === 'string' && s.tableId.startsWith('delivery'));
          return isDeliv && (!s.deliveryStatus || s.deliveryStatus === 'unassigned' || s.deliveryStatus === 'pending');
        });
        setPendingDeliveriesCount(pendingDeliv.length);
      },
      () => {}
    );

    // 3. Count actual pending orders in kitchen queue
    const unsubKitchen = onSnapshot(
      query(collectionGroup(db, 'orders'), where('status', '==', 'pending')),
      (snap) => {
        setKitchenActiveCount(snap.size);
      },
      () => {}
    );

    // 4. Count unread chats for chat indicator
    const unsubChats = onSnapshot(collection(db, 'chats'), (snap) => {
      if (activeView === 'chat') {
        setChatMessagesCount(0);
        return;
      }
      const lastRead = localStorage.getItem('last_chat_read_time') || '';
      const unreadCount = snap.docs.filter(d => {
        const data = d.data();
        return !lastRead || (data.timestamp && data.timestamp > lastRead);
      }).length;
      setChatMessagesCount(unreadCount);
    }, () => {});

    // 5. Count low stock items in inventory for Stock badge
    const unsubIngredients = onSnapshot(collection(db, 'inventory'), (snap) => {
      const low = snap.docs.filter(d => {
        const data = d.data();
        const stock = Number(data.stock ?? 0);
        const minStock = Number(data.minStock ?? 5);
        return stock <= minStock;
      });
      setLowStockCount(low.length);
    }, () => {});

    return () => {
      unsubTables();
      unsubSessions();
      unsubKitchen();
      unsubChats();
      unsubIngredients();
    };
  }, [activeView]);

  const toggleCollapse = () => {
    setIsCollapsed(prev => {
      const next = !prev;
      localStorage.setItem('sidebar_collapsed', String(next));
      return next;
    });
  };

  const toggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    localStorage.setItem('notif_sound_enabled', String(next));
    window.dispatchEvent(new Event('storage'));
    if (next) {
      try { playSuccessSound(); } catch {}
    }
  };

  const [, setSettingsTick] = useState(0);

  useEffect(() => {
    const handleSettingsUpdate = () => setSettingsTick(t => t + 1);
    window.addEventListener('settings_updated', handleSettingsUpdate);
    window.addEventListener('storage', handleSettingsUpdate);
    return () => {
      window.removeEventListener('settings_updated', handleSettingsUpdate);
      window.removeEventListener('storage', handleSettingsUpdate);
    };
  }, []);

  const { settings } = useRestaurantData();
  const localKitchenMode = localStorage.getItem('kitchenMode');
  const isDirectPrint = localKitchenMode ? localKitchenMode === 'direct_print' : (settings as any)?.kitchenMode === 'direct_print';

  const localAllowCashier = localStorage.getItem('allowCashierPos');
  const allowCashierPos = localAllowCashier !== null ? localAllowCashier === 'true' : ((settings as any)?.allowCashierPos !== undefined ? (settings as any).allowCashierPos : true);

  const waiterRoles = ['admin', 'waiter', ...(allowCashierPos ? ['finance'] : [])];

  // Structured 4-group ERP menu matching sister POS ERP suite
  const menuSections = [
    {
      category: 'OPERACIÓN COMERCIAL',
      items: [
        { id: 'dashboard', label: 'Panel General', icon: LayoutDashboard, roles: ['admin', 'waiter', 'cook', 'finance'], badge: 0 },
        { id: 'waiter', label: 'Punto de Venta (POS)', icon: Store, roles: waiterRoles, badge: tableWaitingBillCount },
        { id: 'delivery_dispatch', label: 'Despacho & Deliverys', icon: Truck, roles: ['admin', 'finance'], badge: pendingDeliveriesCount },
        { id: 'delivery_driver', label: 'Mis Entregas (Ruta)', icon: Truck, roles: ['delivery'], badge: pendingDeliveriesCount },
        { id: 'kitchen', label: 'Cocina (KDS)', icon: ChefHat, roles: ['admin', 'cook'], badge: kitchenActiveCount },
        { id: 'crm', label: 'Clientes y CRM', icon: Users, roles: ['admin'], badge: 0 },
        { id: 'chat', label: 'Chat Interno', icon: MessageSquare, roles: ['admin', 'waiter', 'cook', 'finance', 'delivery'], badge: chatMessagesCount > 0 ? '•' : 0 }
      ]
    },
    {
      category: 'CATÁLOGO E INVENTARIO',
      items: [
        { id: 'inventory', label: 'Menú, Inventario & Costos', icon: Package, roles: ['admin'], badge: lowStockCount }
      ]
    },
    {
      category: 'FINANZAS Y CRECIMIENTO',
      items: [
        { id: 'caja', label: 'Caja y Tesorería', icon: Wallet, roles: ['admin', 'finance'], badge: cajaPendingCount },
        { id: 'finance', label: 'Balances y Finanzas', icon: DollarSign, roles: ['admin'], badge: 0 },
        { id: 'analytics', label: 'Analítica y Reportes', icon: TrendingUp, roles: ['admin'], badge: 0 },
        { id: 'marketing', label: 'Marketing y Cupones', icon: Sparkles, roles: ['admin'], badge: 0 }
      ]
    },
    {
      category: 'CONTROL Y SISTEMA',
      items: [
        { id: 'personal', label: 'Personal y Turnos', icon: UserCheck, roles: ['admin'], badge: 0 },
        { id: 'kernel', label: 'Auditoría y Seguridad', icon: ShieldCheck, roles: ['admin'], badge: 0 },
        { id: 'my_shift', label: 'Mi Turno y Perfil', icon: User, roles: ['admin', 'waiter', 'cook', 'finance', 'delivery'], badge: 0 },
        { id: 'menu_settings', label: 'Configuración', icon: Settings, roles: ['admin'], badge: 0 }
      ]
    }
  ];

  // Filter sections and items based on active user role & kitchen mode
  const visibleSections = menuSections
    .map(section => ({
      ...section,
      items: section.items.filter(item => {
        if (item.id === 'kitchen' && isDirectPrint) return false;
        return item.roles.includes(role);
      })
    }))
    .filter(section => section.items.length > 0);

  // Flat list for mobile bar
  const allVisibleItems = visibleSections.flatMap(s => s.items);

  const mobilePrimaryTabs =
    role === 'delivery'
      ? [
          { id: 'delivery_driver', label: 'Ruta', icon: Truck, badge: pendingDeliveriesCount },
          { id: 'chat', label: 'Chat', icon: MessageSquare, badge: chatMessagesCount > 0 ? '•' : 0 },
          { id: 'my_shift', label: 'Turno', icon: User, badge: 0 }
        ]
      : role === 'admin'
      ? [
          { id: 'dashboard', label: 'Inicio', icon: LayoutGrid, badge: 0 },
          { id: 'waiter', label: 'POS', icon: Store, badge: tableWaitingBillCount },
          { id: 'caja', label: 'Caja', icon: Wallet, badge: cajaPendingCount },
          { id: 'inventory', label: 'Menú/Stock', icon: Package, badge: lowStockCount }
        ]
      : role === 'finance'
      ? [
          { id: 'dashboard', label: 'Inicio', icon: LayoutGrid, badge: 0 },
          ...(allowCashierPos ? [{ id: 'waiter', label: 'POS', icon: Store, badge: tableWaitingBillCount }] : []),
          { id: 'caja', label: 'Caja', icon: Wallet, badge: cajaPendingCount },
          { id: 'delivery_dispatch', label: 'Despacho', icon: Truck, badge: pendingDeliveriesCount }
        ]
      : role === 'cook'
      ? [
          { id: 'dashboard', label: 'Inicio', icon: LayoutGrid, badge: 0 },
          ...(!isDirectPrint ? [{ id: 'kitchen', label: 'Cocina', icon: ChefHat, badge: kitchenActiveCount }] : []),
          { id: 'chat', label: 'Chat', icon: MessageSquare, badge: chatMessagesCount > 0 ? '•' : 0 },
          { id: 'my_shift', label: 'Turno', icon: User, badge: 0 }
        ]
      : [
          { id: 'dashboard', label: 'Inicio', icon: LayoutGrid, badge: 0 },
          { id: 'waiter', label: 'POS', icon: Store, badge: tableWaitingBillCount },
          { id: 'chat', label: 'Chat', icon: MessageSquare, badge: chatMessagesCount > 0 ? '•' : 0 },
          { id: 'my_shift', label: 'Turno', icon: User, badge: 0 }
        ];

  const primaryIds = mobilePrimaryTabs.map(t => t.id);
  const isMoreSelected = !primaryIds.includes(activeView);

  // Tools list for "Más Herramientas" drawer matching Screenshot 2:
  const moreToolsList = [
    {
      id: 'delivery_dispatch',
      title: 'Despacho & Deliverys',
      subtitle: 'Torre de control, asignación a repartidores y WhatsApp',
      icon: Truck,
      roles: ['admin', 'finance'],
      badge: pendingDeliveriesCount,
      action: () => {
        onViewChange('delivery_dispatch');
        setIsMobileMoreOpen(false);
      }
    },
    {
      id: 'compras',
      title: 'Compras & Proveedores',
      subtitle: 'Órdenes de compra y gestión de proveedores',
      icon: Truck,
      roles: ['admin'],
      action: () => {
        onViewChange('inventory');
        setIsMobileMoreOpen(false);
      }
    },
    {
      id: 'crm',
      title: 'Clientes & Fiado (CRM)',
      subtitle: 'Deudas, abonos e historial de clientes',
      icon: Users,
      roles: ['admin'],
      action: () => {
        onViewChange('crm');
        setIsMobileMoreOpen(false);
      }
    },
    {
      id: 'finance',
      title: 'Balances & Finanzas',
      subtitle: 'Cierre Z, flujo de caja, cuentas e ingresos',
      icon: Wallet,
      roles: ['admin'],
      action: () => {
        onViewChange('finance');
        setIsMobileMoreOpen(false);
      }
    },
    {
      id: 'analytics',
      title: 'Estadísticas & IA',
      subtitle: 'Métricas de ventas y Asistente IA',
      icon: TrendingUp,
      roles: ['admin'],
      action: () => {
        onViewChange('analytics');
        setIsMobileMoreOpen(false);
      }
    },
    {
      id: 'marketing',
      title: 'Marketing & Descuentos',
      subtitle: 'Cupones y promociones',
      icon: Sparkles,
      roles: ['admin'],
      action: () => {
        onViewChange('marketing');
        setIsMobileMoreOpen(false);
      }
    },
    {
      id: 'personal',
      title: 'Personal & Turnos',
      subtitle: 'PINs de acceso, cajeros/contadores y asistencia',
      icon: UserCheck,
      roles: ['admin'],
      action: () => {
        onViewChange('personal');
        setIsMobileMoreOpen(false);
      }
    },
    {
      id: 'kernel',
      title: 'Bitácora de Auditoría',
      subtitle: 'Trazabilidad forense e historial de cambios global',
      icon: ShieldCheck,
      roles: ['admin'],
      action: () => {
        onViewChange('kernel');
        setIsMobileMoreOpen(false);
      }
    },
    {
      id: 'menu_settings',
      title: 'Configuración del Menú',
      subtitle: 'Platos, combos, mesas y ajustes del local',
      icon: Settings,
      roles: ['admin'],
      action: () => {
        onViewChange('menu_settings');
        setIsMobileMoreOpen(false);
      }
    },
    {
      id: 'kitchen',
      title: 'Cocina (KDS)',
      subtitle: 'Monitor de comandas y tiempos de preparación',
      icon: ChefHat,
      roles: ['admin', 'cook'],
      action: () => {
        onViewChange('kitchen');
        setIsMobileMoreOpen(false);
      }
    },
    {
      id: 'chat',
      title: 'Chat del Equipo',
      subtitle: 'Comunicación interna entre colaboradores',
      icon: MessageSquare,
      roles: ['admin', 'waiter', 'cook', 'finance'],
      badge: chatMessagesCount > 0 ? '•' : 0,
      action: () => {
        onViewChange('chat');
        setIsMobileMoreOpen(false);
      }
    },
    {
      id: 'my_shift',
      title: 'Mi Turno & Perfil',
      subtitle: 'Control de asistencia, horario y perfil personal',
      icon: User,
      roles: ['admin', 'waiter', 'cook', 'finance'],
      action: () => {
        onViewChange('my_shift');
        setIsMobileMoreOpen(false);
      }
    }
  ].filter(tool => tool.roles.includes(role));

  const moreHasBadge = moreToolsList.some(tool => !!tool.badge);

  const sidebarTheme = (settings as any)?.sidebarTheme || localStorage.getItem('restaurant_sidebar_theme') || 'minimalist';
  const bgTheme = (settings as any)?.bgTheme || localStorage.getItem('restaurant_bg_theme') || 'kinetic';
  const rawBrandColor = (settings as any)?.brandColor || localStorage.getItem('restaurant_brand_color') || '#2563eb';
  const isWhiteOrLight = !rawBrandColor || rawBrandColor.toLowerCase() === '#ffffff' || rawBrandColor.toLowerCase() === '#fff' || rawBrandColor.toLowerCase() === 'white';
  const safeBrandColor = isWhiteOrLight ? '#2563eb' : rawBrandColor;
  const brandColor = rawBrandColor;

  const isDarkSidebar = sidebarTheme === 'dark' || bgTheme === 'dark_luxury';
  const isBrandSidebar = sidebarTheme === 'brand';

  return (
    <>
      {/* Desktop Sidebar */}
      <motion.aside
        initial={false}
        animate={{ width: isCollapsed ? 76 : 248 }}
        transition={{ duration: 0.22, ease: 'easeInOut' }}
        style={isBrandSidebar ? { backgroundColor: brandColor } : undefined}
        className={`hidden md:flex h-dvh flex-col relative z-50 select-none shrink-0 transition-colors ${
          isDarkSidebar 
            ? 'bg-[#0B0F17] text-white border-r border-slate-800/80' 
            : isBrandSidebar 
              ? 'text-white border-r border-white/15' 
              : 'bg-white text-slate-900 border-r border-slate-200/80'
        }`}
      >
        {/* Top Header: Business Logo, Name, Slogan & Collapse Toggle */}
        <div className={`h-[clamp(44px,6.2vh,56px)] transition-all shrink-0 ${
          isDarkSidebar 
            ? 'border-b border-slate-800/70' 
            : isBrandSidebar 
              ? 'border-b border-white/15' 
              : 'border-b border-slate-200/70'
        } ${isCollapsed ? 'px-3 flex items-center justify-center' : 'px-4 flex items-center justify-between gap-2'}`}>
          {isCollapsed ? (
            <button 
              onClick={toggleCollapse}
              title="Expandir menú"
              className={`w-8 h-8 rounded-xl border overflow-hidden flex items-center justify-center transition-all cursor-pointer group ${
                isDarkSidebar 
                  ? 'border-slate-800 bg-slate-900 text-white' 
                  : isBrandSidebar 
                    ? 'border-white/20 bg-white/10 text-white' 
                    : 'border-brand-soft bg-brand-soft text-brand'
              }`}
            >
              {logoUrl ? (
                <img src={logoUrl} alt={restaurantName} className="w-full h-full object-cover" />
              ) : (
                <span className="font-extrabold text-sm">
                  {restaurantName.charAt(0).toUpperCase()}
                </span>
              )}
            </button>
          ) : (
            <>
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <div className={`w-8 h-8 rounded-xl border overflow-hidden flex items-center justify-center shrink-0 ${
                  isDarkSidebar 
                    ? 'border-slate-800 bg-slate-900 text-white' 
                    : isBrandSidebar 
                      ? 'border-white/20 bg-white/10 text-white' 
                      : 'border-brand-soft bg-brand-soft text-brand'
                }`}>
                  {logoUrl ? (
                    <img src={logoUrl} alt={restaurantName} className="w-full h-full object-cover" />
                  ) : (
                    <span className="font-extrabold text-sm">
                      {restaurantName.charAt(0).toUpperCase()}
                    </span>
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <h1 className={`font-bold text-[13px] tracking-tight truncate leading-tight ${
                    isDarkSidebar || isBrandSidebar ? 'text-white' : 'text-slate-900'
                  }`}>
                    {restaurantName}
                  </h1>
                  <p className={`text-[9.5px] font-semibold tracking-wider uppercase truncate mt-0.5 ${
                    isDarkSidebar ? 'text-slate-400' : isBrandSidebar ? 'text-white/75' : 'text-slate-400'
                  }`}>
                    {slogan}
                  </p>
                </div>
              </div>

              <button 
                onClick={toggleCollapse}
                className={`w-6 h-6 rounded-lg flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                  isDarkSidebar 
                    ? 'bg-slate-800 hover:bg-slate-700 text-slate-300' 
                    : isBrandSidebar 
                      ? 'bg-white/20 hover:bg-white/30 text-white' 
                      : 'hover:bg-slate-100 text-slate-400 hover:text-slate-700'
                }`}
                title="Contraer menú"
              >
                <ChevronLeft size={14} strokeWidth={2.2} />
              </button>
            </>
          )}
        </div>

        {/* Navigation Sections (auto-scaled so ALL 15 items fit with zero scroll even on 1366x768 laptops, keeping open/closed identical) */}
        <nav className="flex-1 min-h-0 overflow-y-auto px-3 py-[clamp(4px,1.2vh,16px)] scrollbar-none flex flex-col gap-[clamp(4px,1.1vh,14px)]">
          {visibleSections.map((section) => (
            <div key={section.category} className="flex flex-col gap-[clamp(1px,0.2vh,2px)]">
              {/* Fixed-height section title/divider slot so expanded and collapsed keep identical vertical rhythm */}
              <div
                className={`h-[clamp(14px,2vh,20px)] flex items-center shrink-0 ${
                  isCollapsed ? 'justify-center px-0' : 'px-3'
                }`}
              >
                {!isCollapsed ? (
                  <span
                    className={`text-[9.5px] font-bold tracking-wider uppercase truncate leading-none ${
                      isDarkSidebar ? 'text-slate-500' : isBrandSidebar ? 'text-white/65' : 'text-slate-400'
                    }`}
                  >
                    {section.category}
                  </span>
                ) : (
                  <div
                    className={`w-6 border-t ${
                      isDarkSidebar ? 'border-slate-800' : isBrandSidebar ? 'border-white/25' : 'border-slate-200/80'
                    }`}
                  />
                )}
              </div>

              {section.items.map((item) => {
                const isSelected = activeView === item.id;
                const hasBadge = !!item.badge;
                const isDot = item.badge === '•';
                const IconComponent = item.icon;

                const buttonClass = isSelected
                  ? isBrandSidebar
                    ? 'bg-white text-slate-900 font-bold shadow-2xs border border-transparent'
                    : isDarkSidebar
                      ? 'text-white font-semibold border'
                      : 'font-semibold border'
                  : isBrandSidebar
                    ? 'text-white/80 hover:bg-white/15 hover:text-white font-medium border border-transparent'
                    : isDarkSidebar
                      ? 'text-slate-400 hover:bg-slate-800/60 hover:text-white font-medium border border-transparent'
                      : 'text-slate-600 font-medium hover:bg-slate-50 hover:text-slate-900 border border-transparent';

                const selectedStyle = isSelected && !isBrandSidebar
                  ? isDarkSidebar
                    ? {
                        backgroundColor: `${safeBrandColor}24`,
                        borderColor: `${safeBrandColor}45`,
                        color: '#ffffff'
                      }
                    : {
                        backgroundColor: `${safeBrandColor}12`,
                        borderColor: `${safeBrandColor}28`,
                        color: safeBrandColor
                      }
                  : undefined;

                return (
                  <button
                    key={item.id}
                    onClick={() => onViewChange(item.id)}
                    title={isCollapsed ? item.label : undefined}
                    style={selectedStyle}
                    className={`w-full h-[clamp(25px,3.65vh,36px)] flex items-center rounded-xl transition-colors relative cursor-pointer shrink-0 ${
                      isCollapsed 
                        ? 'justify-center px-0' 
                        : 'gap-2.5 px-3 text-left'
                    } ${buttonClass}`}
                  >
                    <div className="relative shrink-0 flex items-center justify-center">
                      <IconComponent 
                        style={isSelected && !isBrandSidebar ? { color: isDarkSidebar ? '#ffffff' : safeBrandColor } : undefined}
                        className={`w-[clamp(14px,1.8vh,16px)] h-[clamp(14px,1.8vh,16px)] transition-colors ${
                          isSelected 
                            ? isBrandSidebar ? 'text-slate-900 stroke-[2.25]' : 'stroke-[2.2]' 
                            : isDarkSidebar ? 'text-slate-400 stroke-[1.85]' : isBrandSidebar ? 'text-white/80 stroke-[1.85]' : 'text-slate-400 stroke-[1.85]'
                        }`} 
                      />
                      {hasBadge && isCollapsed && (
                        <span className={`absolute -top-1 -right-1 rounded-full flex items-center justify-center font-bold leading-none ${
                          isDot 
                            ? 'w-2 h-2 bg-emerald-500 ring-2 ring-white' 
                            : 'text-[8.5px] min-w-4 h-4 px-1 bg-rose-500 text-white ring-2 ring-white'
                        }`}>
                          {!isDot && item.badge}
                        </span>
                      )}
                    </div>

                    {!isCollapsed && (
                      <span className="text-[clamp(11.5px,1.55vh,12.5px)] truncate tracking-tight flex-1 leading-none">
                        {item.label}
                      </span>
                    )}

                    {!isCollapsed && hasBadge && (
                      <span className={`ml-auto text-[10px] font-bold px-1.5 py-0.5 rounded-md tabular-nums shrink-0 leading-none ${
                        isDot
                          ? 'w-2 h-2 p-0 rounded-full bg-emerald-500'
                          : isSelected
                            ? 'bg-rose-500 text-white'
                            : 'bg-rose-50 text-rose-600 border border-rose-200/70'
                      }`}>
                        {!isDot && item.badge}
                      </span>
                    )}

                    {!isCollapsed && item.id === 'my_shift' && role !== 'admin' && (
                      <span className={`ml-auto text-[10px] font-bold px-2 py-0.5 rounded-md shrink-0 leading-none ${
                        hasActiveClockIn ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                      }`}>
                        {hasActiveClockIn ? 'En Turno' : 'Fichar'}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Bottom Section: Divider, Sound Toggle, Logout */}
        <div className={`px-3 py-[clamp(4px,0.8vh,8px)] shrink-0 flex flex-col gap-[clamp(1px,0.2vh,2px)] border-t ${
          isDarkSidebar ? 'border-slate-800/70' : isBrandSidebar ? 'border-white/15' : 'border-slate-200/70'
        }`}>
          <button
            onClick={toggleSound}
            title={soundEnabled ? 'Silenciar sonidos del sistema' : 'Activar sonidos del sistema'}
            className={`w-full h-[clamp(26px,3.6vh,36px)] flex items-center transition-colors rounded-xl cursor-pointer ${
              isCollapsed 
                ? 'justify-center px-0' 
                : 'gap-2.5 px-3 text-left'
            } ${
              isDarkSidebar
                ? 'hover:bg-slate-800/60'
                : isBrandSidebar
                  ? 'hover:bg-white/15'
                  : 'hover:bg-slate-50'
            }`}
          >
            <div className="shrink-0 flex items-center justify-center">
              {soundEnabled ? (
                <Volume2 className={`w-[clamp(14px,1.8vh,16px)] h-[clamp(14px,1.8vh,16px)] ${isBrandSidebar ? 'text-white stroke-[2]' : 'text-emerald-600 stroke-[2]'}`} />
              ) : (
                <VolumeX className={`w-[clamp(14px,1.8vh,16px)] h-[clamp(14px,1.8vh,16px)] ${isBrandSidebar ? 'text-white/70 stroke-[2]' : 'text-slate-400 stroke-[2]'}`} />
              )}
            </div>
            {!isCollapsed && (
              <span className={`text-[clamp(11.5px,1.5vh,12px)] font-semibold truncate leading-none ${
                isDarkSidebar || isBrandSidebar ? 'text-slate-200' : 'text-emerald-700'
              }`}>
                {soundEnabled ? 'Sonido & Alertas' : 'Sonido Silenciado'}
              </span>
            )}
          </button>

          <button
            id="desktop-logout-btn"
            onClick={onLogout}
            title="Cerrar Sesión"
            className={`w-full h-[clamp(26px,3.6vh,36px)] flex items-center transition-colors rounded-xl cursor-pointer ${
              isCollapsed 
                ? 'justify-center px-0' 
                : 'gap-2.5 px-3 text-left'
            } ${
              isDarkSidebar
                ? 'hover:bg-rose-500/15 text-rose-400'
                : isBrandSidebar
                  ? 'hover:bg-white/15 text-white'
                  : 'hover:bg-rose-50 text-rose-600'
            }`}
          >
            <div className="shrink-0 flex items-center justify-center">
              <LogOut className={`w-[clamp(14px,1.8vh,16px)] h-[clamp(14px,1.8vh,16px)] ${isBrandSidebar ? 'text-white stroke-[2]' : 'text-rose-500 stroke-[2]'}`} />
            </div>
            {!isCollapsed && (
              <span className={`text-[clamp(11.5px,1.5vh,12px)] font-semibold truncate leading-none ${isBrandSidebar ? 'text-white' : 'text-rose-600'}`}>
                Cerrar Sesión
              </span>
            )}
          </button>
        </div>
      </motion.aside>

      {/* Mobile Suspended Floating Pill Navigation Dock (Menú Flotante Píldora - Exact match from reference) */}
      {!isInsideTable && (
        <>
          <nav 
            aria-label="Navegación Móvil"
            className={`md:hidden fixed bottom-2.5 sm:bottom-3 left-1/2 -translate-x-1/2 z-50 bg-white border border-slate-200/90 shadow-[0_8px_20px_rgba(0,0,0,0.1),0_2px_6px_rgba(0,0,0,0.04)] rounded-full p-1 grid ${
              mobilePrimaryTabs.length === 3 ? 'grid-cols-4' : 'grid-cols-5'
            } items-center w-[88vw] max-w-[345px] select-none ring-1 ring-black/[0.04]`}
          >
            {mobilePrimaryTabs.map((item) => {
              const isSelected = activeView === item.id && !isMobileMoreOpen;
              const hasBadge = !!item.badge;
              const IconComponent = item.icon;

              return (
                <button
                  key={item.id}
                  onClick={() => {
                    setIsMobileMoreOpen(false);
                    onViewChange(item.id);
                  }}
                  style={isSelected ? { backgroundColor: safeBrandColor, color: '#ffffff' } : undefined}
                  className={`relative flex flex-col items-center justify-center h-[38px] rounded-full transition-all duration-200 cursor-pointer ${
                    isSelected 
                      ? 'bg-[#2563EB] text-white shadow-xs shadow-blue-500/25' 
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                  }`}
                >
                  <div className="relative flex items-center justify-center">
                    <IconComponent 
                      size={16} 
                      className={isSelected ? 'text-white stroke-[2.2]' : 'text-slate-600 stroke-[1.9]'} 
                    />
                    {hasBadge && (
                      <span className="absolute -top-1 -right-2 text-[8px] min-w-[14px] h-[14px] px-0.5 bg-rose-500 text-white rounded-full flex items-center justify-center font-bold ring-1.5 ring-white shadow-xs">
                        {typeof item.badge === 'number' && item.badge > 99 ? '99+' : item.badge}
                      </span>
                    )}
                  </div>
                  <span className={`text-[9px] tracking-tight mt-0.5 leading-none ${
                    isSelected ? 'text-white font-bold' : 'text-slate-600 font-semibold'
                  }`}>
                    {item.label}
                  </span>
                </button>
              );
            })}

            {/* 5th Pill button: "Más" */}
            <button
              onClick={() => setIsMobileMoreOpen(prev => !prev)}
              style={isMoreSelected || isMobileMoreOpen ? { backgroundColor: safeBrandColor, color: '#ffffff' } : undefined}
              className={`relative flex flex-col items-center justify-center h-[38px] rounded-full transition-all duration-200 cursor-pointer ${
                isMoreSelected || isMobileMoreOpen
                  ? 'bg-[#2563EB] text-white shadow-xs shadow-blue-500/25' 
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <div className="relative flex items-center justify-center">
                <Sparkles 
                  size={16} 
                  className={isMoreSelected || isMobileMoreOpen ? 'text-white stroke-[2.2]' : 'text-slate-600 stroke-[1.9]'} 
                />
                {moreHasBadge && (
                  <span className="absolute -top-0.5 -right-1 w-1.5 h-1.5 rounded-full bg-rose-500 ring-1 ring-white shadow-xs" />
                )}
              </div>
              <span className={`text-[9px] tracking-tight mt-0.5 leading-none ${
                isMoreSelected || isMobileMoreOpen ? 'text-white font-bold' : 'text-slate-600 font-semibold'
              }`}>
                Más
              </span>
            </button>
          </nav>

          {/* Slide-up Sheet for "Más Herramientas" matching Screenshot 2 */}
          <AnimatePresence>
            {isMobileMoreOpen && (
              <>
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={() => setIsMobileMoreOpen(false)}
                  className="md:hidden fixed inset-0 bg-black/60 backdrop-blur-xs z-50 cursor-pointer"
                />
                <motion.div
                  initial={{ y: '100%' }}
                  animate={{ y: 0 }}
                  exit={{ y: '100%' }}
                  transition={{ type: 'spring', damping: 28, stiffness: 320 }}
                  className="md:hidden fixed bottom-0 left-0 right-0 bg-white rounded-t-[32px] border-t border-slate-100 z-50 p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-2xl max-h-[85vh] flex flex-col"
                >
                  {/* Sheet Header matching Screenshot 2 */}
                  <div className="flex items-center justify-between pb-3.5 border-b border-slate-100 mb-3.5 shrink-0">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-2xl bg-brand-soft text-brand flex items-center justify-center shrink-0">
                        <Sparkles size={20} className="stroke-[2.2]" />
                      </div>
                      <div>
                        <h3 className="font-bold text-slate-900 text-base leading-tight">Más Herramientas</h3>
                        <p className="text-xs text-slate-400 font-normal mt-0.5">Gestión avanzada del negocio</p>
                      </div>
                    </div>
                    <button
                      onClick={() => setIsMobileMoreOpen(false)}
                      className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center transition-colors cursor-pointer"
                      title="Cerrar"
                    >
                      <X size={18} />
                    </button>
                  </div>

                  {/* Single column tool card list matching Screenshot 2 */}
                  <div className="space-y-2.5 overflow-y-auto pr-1 flex-1 scrollbar-thin">
                    {moreToolsList.map((tool) => (
                      <button
                        key={tool.id}
                        onClick={tool.action}
                        className={`w-full bg-slate-50/70 hover:bg-slate-100/90 border rounded-2xl p-3.5 flex items-center gap-3.5 transition-all text-left cursor-pointer group ${
                          activeView === tool.id ? 'border-brand bg-brand-soft shadow-2xs' : 'border-slate-100/90'
                        }`}
                      >
                        <div className="w-11 h-11 rounded-xl bg-white shadow-2xs border border-slate-100/90 flex items-center justify-center text-slate-700 shrink-0 group-hover:scale-105 transition-transform">
                          <tool.icon size={22} className={activeView === tool.id ? 'text-brand' : 'text-slate-700 stroke-[1.8]'} />
                        </div>
                        <div className="flex-1 overflow-hidden">
                          <h4 className="text-sm font-bold text-slate-900 leading-snug truncate">{tool.title}</h4>
                          <p className="text-xs text-slate-400 font-normal mt-0.5 truncate">{tool.subtitle}</p>
                        </div>
                        {tool.badge ? (
                          <span className="text-[9px] font-black px-2 py-0.5 rounded-full bg-rose-500 text-white shrink-0">
                            {tool.badge}
                          </span>
                        ) : null}
                      </button>
                    ))}
                  </div>

                  {/* Bottom Actions: Audio Toggle & Logout */}
                  <div className="pt-3.5 border-t border-slate-100 mt-3 grid grid-cols-2 gap-2 shrink-0">
                    <button
                      onClick={toggleSound}
                      className="flex items-center justify-center gap-2 p-3 bg-slate-50 hover:bg-slate-100 rounded-xl text-xs font-bold text-slate-700 cursor-pointer"
                    >
                      {soundEnabled ? (
                        <>
                          <Volume2 size={16} className="text-emerald-500" />
                          <span>Audio Activo</span>
                        </>
                      ) : (
                        <>
                          <VolumeX size={16} className="text-slate-400" />
                          <span>Sin Audio</span>
                        </>
                      )}
                    </button>
                    <button
                      onClick={() => {
                        setIsMobileMoreOpen(false);
                        onLogout();
                      }}
                      className="flex items-center justify-center gap-2 p-3 bg-rose-50 hover:bg-rose-100 rounded-xl text-xs font-bold text-rose-600 cursor-pointer"
                    >
                      <LogOut size={16} />
                      <span>Cerrar Sesión</span>
                    </button>
                  </div>
                </motion.div>
              </>
            )}
          </AnimatePresence>
        </>
      )}
    </>
  );
}
