import React, { useState, useEffect } from 'react';
import { 
  Search, 
  Keyboard, 
  Bell, 
  Lock, 
  Command,
  Star,
  ShieldCheck,
  UtensilsCrossed,
  ChefHat,
  DollarSign,
  LayoutDashboard,
  Package,
  Wallet,
  Users,
  UserCheck,
  Sparkles,
  Settings,
  Clock,
  MessageSquare,
  TrendingUp,
  Truck
} from 'lucide-react';
import { useCurrency } from '../context/CurrencyContext';
import { useBookmarks } from '../lib/bookmarks';
import { APP_VERSION } from '../types';

interface TopBarProps {
  onOpenSearch: () => void;
  onOpenShortcuts: () => void;
  currentUser?: any;
  activeView?: string;
  onViewChange?: (view: string) => void;
  restaurantName?: string;
  logoUrl?: string;
}

const VIEW_LABELS: Record<string, { label: string; icon: any }> = {
  waiter: { label: 'Mesas', icon: UtensilsCrossed },
  kitchen: { label: 'Cocina', icon: ChefHat },
  caja: { label: 'Caja', icon: DollarSign },
  dashboard: { label: 'Inicio', icon: LayoutDashboard },
  menu_settings: { label: 'Configuración', icon: Settings },
  delivery_dispatch: { label: 'Despacho', icon: Truck },
  delivery_driver: { label: 'Mis Entregas', icon: Truck },
  inventory: { label: 'Inventario', icon: Package },
  finance: { label: 'Finanzas', icon: Wallet },
  crm: { label: 'Clientes', icon: Users },
  personal: { label: 'Personal', icon: UserCheck },
  marketing: { label: 'Marketing', icon: Sparkles },
  kernel: { label: 'Ajustes', icon: Settings },
  my_shift: { label: 'Mi Turno', icon: Clock },
  chat: { label: 'Chat', icon: MessageSquare },
  analytics: { label: 'Reportes', icon: TrendingUp },
};

import { useRestaurantData } from '../hooks/useRestaurantData';

export default function TopBar({ 
  onOpenSearch, 
  onOpenShortcuts, 
  currentUser, 
  activeView,
  onViewChange,
  restaurantName = "Q' Sandwich",
  logoUrl
}: TopBarProps) {
  const { activeCurrency, currentRateBs, currencySymbol, ratesLoaded } = useCurrency();
  const { bookmarks } = useBookmarks();
  const { settings } = useRestaurantData();
  const [unreadCount, setUnreadCount] = useState(0);
  const [isInsideTable, setIsInsideTable] = useState(false);

  const sidebarTheme = (settings as any)?.sidebarTheme || localStorage.getItem('restaurant_sidebar_theme') || 'minimalist';
  const bgTheme = (settings as any)?.bgTheme || localStorage.getItem('restaurant_bg_theme') || 'kinetic';
  const brandColor = (settings as any)?.brandColor || localStorage.getItem('restaurant_brand_color') || '#2563eb';

  const isDark = sidebarTheme === 'dark' || bgTheme === 'dark_luxury';
  const isBrand = sidebarTheme === 'brand';

  // Hide TopBar when waiter is inside a table comanda view
  useEffect(() => {
    const handleTableModal = (e: any) => {
      setIsInsideTable(!!e.detail?.isOpen);
    };
    window.addEventListener('table_modal_state', handleTableModal);
    return () => window.removeEventListener('table_modal_state', handleTableModal);
  }, []);

  // Listen to live notification counts broadcast
  useEffect(() => {
    const handleCounts = (e: any) => {
      if (e.detail && typeof e.detail.unreadCount === 'number') {
        setUnreadCount(e.detail.unreadCount);
      }
    };

    window.addEventListener('notification_counts_updated', handleCounts);
    return () => window.removeEventListener('notification_counts_updated', handleCounts);
  }, []);

  const handleOpenNotifications = () => {
    window.dispatchEvent(new CustomEvent('open_notifications_drawer'));
  };

  const handleOpenBookmarks = () => {
    window.dispatchEvent(new CustomEvent('open_cases_drawer'));
  };

  if (isInsideTable) {
    return null;
  }

  const safeBrandColor = !brandColor || brandColor.toLowerCase() === '#ffffff' || brandColor.toLowerCase() === '#fff' ? '#2563eb' : brandColor;
  const canOpenPos = currentUser && ['admin', 'waiter', 'finance'].includes(currentUser.role);

  return (
    <header 
      className={`w-full h-14 px-3 sm:px-6 items-center justify-between gap-2 sm:gap-4 shrink-0 z-30 transition-colors ${
        activeView === 'kitchen' ? 'hidden md:flex' : 'flex'
      } ${
        isDark 
          ? 'bg-[#090D16] text-white border-b border-slate-800/80' 
          : 'bg-white text-slate-900 border-b border-slate-200/80'
      }`}
    >
      {/* Left: Role/Version & Omnipresent Search Bar */}
      <div className="flex items-center gap-2.5 flex-1 min-w-0 max-w-full md:max-w-lg">
        {/* Mobile compact bar */}
        <div className="flex md:hidden items-center gap-1.5 min-w-0 overflow-x-auto no-scrollbar py-0.5">
          {currentUser && (
            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200/80 shrink-0">
              {currentUser.role}
            </span>
          )}
          <div 
            title="Moneda y tasa de cambio"
            className="flex items-center gap-1 bg-emerald-50 border border-emerald-200/80 px-2.5 py-0.5 rounded-md text-[10px] font-bold text-emerald-700 font-mono shrink-0"
          >
            <span>{ratesLoaded ? `1 ${currencySymbol} = Bs. ${currentRateBs.toFixed(2)}` : `1 ${currencySymbol} = ...`}</span>
          </div>
        </div>

        {/* Desktop compact role + Search trigger matching sister ERP */}
        <div className="hidden md:flex items-center gap-2.5 w-full">
          {currentUser && (
            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-1 rounded-lg bg-slate-100 text-slate-600 border border-slate-200/80 shrink-0">
              {currentUser.role === 'admin' ? 'ADMIN' : currentUser.role}
            </span>
          )}
          <button
            onClick={onOpenSearch}
            type="button"
            className="flex-1 max-w-sm flex items-center justify-between gap-3 bg-slate-50 hover:bg-slate-100/80 border border-slate-200/80 hover:border-slate-300 px-3 py-1.5 rounded-xl text-slate-400 hover:text-slate-700 transition-colors cursor-pointer group"
          >
            <div className="flex items-center gap-2 min-w-0">
              <Search size={14} className="text-slate-400 group-hover:text-brand transition-colors shrink-0" />
              <span className="text-xs font-medium truncate">
                Buscar platos, clientes, ventas, ajustes...
              </span>
            </div>
            <kbd className="inline-flex items-center gap-0.5 px-1.5 py-0.5 bg-white border border-slate-200/80 rounded-md text-[10px] font-mono font-semibold text-slate-400 shrink-0">
              <Command size={9} /> K
            </kbd>
          </button>
        </div>
      </div>

      {/* Right Controls: Rate + Utilities + Primary POS Button + User */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        {/* Mobile Search Icon Button */}
        <button
          onClick={onOpenSearch}
          type="button"
          title="Buscar en el sistema"
          className="flex md:hidden items-center justify-center w-8 h-8 bg-slate-50 hover:bg-slate-100 text-slate-600 rounded-xl transition-colors cursor-pointer border border-slate-200/80"
        >
          <Search size={15} />
        </button>

        {/* Currency Exchange Rate Indicator (Desktop) */}
        <div 
          title="Moneda y tasa de cambio configuradas"
          className="hidden md:flex items-center gap-1.5 bg-emerald-50/90 border border-emerald-200/80 px-3 py-1.5 rounded-xl text-xs select-none"
        >
          <span className="text-[11px] font-bold text-emerald-700">
            {activeCurrency}
          </span>
          <span className="text-emerald-300">·</span>
          <span className="font-mono font-bold text-emerald-800 text-xs">
            {ratesLoaded ? `Bs. ${currentRateBs.toFixed(2)}` : 'Bs. ...'}
          </span>
        </div>

        {/* Keyboard Shortcuts (Desktop) */}
        <button
          onClick={onOpenShortcuts}
          type="button"
          title="Atajos de Teclado (F1)"
          className="hidden lg:flex items-center justify-center w-8 h-8 bg-white hover:bg-slate-50 text-slate-500 hover:text-slate-900 rounded-xl transition-colors cursor-pointer border border-slate-200/80"
        >
          <Keyboard size={15} />
        </button>

        {/* Favoritos */}
        <button
          onClick={handleOpenBookmarks}
          type="button"
          title="Favoritos y Marcadores"
          className="flex items-center justify-center w-8 h-8 bg-white hover:bg-amber-50 text-slate-500 hover:text-amber-600 rounded-xl transition-colors cursor-pointer relative border border-slate-200/80"
        >
          <Star size={15} className={bookmarks.length > 0 ? "fill-amber-400 text-amber-500" : ""} />
          {bookmarks.length > 0 && (
            <span className="absolute -top-1 -right-1 bg-amber-500 text-white text-[9px] font-bold min-w-[15px] h-[15px] px-0.5 rounded-full flex items-center justify-center border border-white">
              {bookmarks.length > 9 ? '9+' : bookmarks.length}
            </span>
          )}
        </button>

        {/* Notificaciones */}
        <button
          onClick={handleOpenNotifications}
          type="button"
          title="Alertas y Notificaciones"
          className="flex items-center justify-center w-8 h-8 bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-600 rounded-xl transition-colors cursor-pointer relative border border-slate-200/80"
        >
          <Bell size={15} />
          {unreadCount > 0 && (
            <span className="absolute -top-1 -right-1 bg-rose-600 text-white text-[9px] font-bold min-w-[15px] h-[15px] px-0.5 rounded-full flex items-center justify-center border border-white">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </button>

        {/* Signature Primary Quick-Launch POS Button (Exact sister ERP match) */}
        {canOpenPos && onViewChange && (
          <button
            type="button"
            onClick={() => onViewChange('waiter')}
            className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-1.5 btn-brand rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap shrink-0"
          >
            <UtensilsCrossed size={13} />
            <span>POS</span>
          </button>
        )}

        {/* User Avatar */}
        {currentUser && (
          <button
            type="button"
            onClick={() => onViewChange?.('my_shift')}
            title={currentUser.name || 'Mi Perfil'}
            className="flex items-center gap-2 pl-2 border-l border-slate-200/80 cursor-pointer group"
          >
            <div className="w-8 h-8 rounded-full bg-slate-900 text-white font-bold text-xs flex items-center justify-center shrink-0 transition-all">
              {currentUser.name ? currentUser.name.charAt(0).toUpperCase() : 'A'}
            </div>
            <div className="hidden xl:block text-left leading-tight">
              <div className="text-xs font-bold text-slate-800 truncate max-w-[110px]">
                {currentUser.name || 'Usuario'}
              </div>
              <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                {currentUser.role === 'admin' ? 'Admin' : currentUser.role}
              </div>
            </div>
          </button>
        )}
      </div>
    </header>
  );
}
