/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { onAuthStateChanged, signInAnonymously, signOut } from 'firebase/auth';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { auth, db } from './lib/firebase';
import { User, Role } from './types';
import Sidebar from './components/Sidebar';
import AuthView from './views/AuthView';
import WaiterView from './views/WaiterView';
import KDSView from './views/KDSView';
import AdminView from './views/AdminView';
import InventoryView from './views/InventoryView';
import ClientView from './views/ClientView';
import CRMView from './views/CRMView';
import PersonalView from './views/PersonalView';
import MenuSettingsView from './views/MenuSettingsView';
import MarketingView from './views/MarketingView';
import KernelView from './views/KernelView';
import FinanceView from './views/FinanceView';
import CajaView from './views/CajaView';
import DashboardView from './views/DashboardView';
import ChatView from './views/ChatView';
import MyShiftView from './views/MyShiftView';
import DeliveryDispatchView from './views/DeliveryDispatchView';
import DeliveryDriverView from './views/DeliveryDriverView';
import { useRestaurantData } from './hooks/useRestaurantData';
import { useCurrency } from './context/CurrencyContext';
import { updateSEOMetadata } from './lib/seo';
import { logAction } from './lib/logger';
import NotificationManager from './components/NotificationManager';
import TopBar from './components/TopBar';
import GlobalSearchModal from './components/GlobalSearchModal';
import KeyboardShortcutsModal from './components/KeyboardShortcutsModal';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { Lock, Clock } from 'lucide-react';

export default function App() {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [activeView, setActiveView] = useState('dashboard');
  const [fallbackRole, setFallbackRole] = useState<string | null>(localStorage.getItem('demo_fallback_role'));
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [activeNotifTab, setActiveNotifTab] = useState<'alerts' | 'bookmarks' | null>(null);
  const [hasActiveClockIn, setHasActiveClockIn] = useState<boolean>(true);
  const [bypassQrPortal, setBypassQrPortal] = useState(false);

  const handleSelectView = (view: string) => {
    setIsSearchOpen(false);
    setIsShortcutsOpen(false);
    setActiveNotifTab(null);
    setActiveView(view);
  };

  const { settings } = useRestaurantData();
  const [isInsideTable, setIsInsideTable] = useState(false);

  // Sync with table comanda state to eliminate layout margins and floating modal effect
  useEffect(() => {
    const handleTableModal = (e: any) => {
      setIsInsideTable(!!e.detail?.isOpen);
    };
    window.addEventListener('table_modal_state', handleTableModal);
    return () => window.removeEventListener('table_modal_state', handleTableModal);
  }, []);

  // Keep kitchen KDS accessible from Panel General / Sidebar even when direct_print is active
  // (KDSView displays the direct-print banner while allowing kitchen monitoring).
  useEffect(() => {
    const handleCheckDirectPrint = () => {
      if (activeView === 'kds') {
        setActiveView('kitchen');
      }
    };
    handleCheckDirectPrint();
  }, [activeView]);

  // Operational clock-in status listener below

  // Listen to employee active clock-in status
  useEffect(() => {
    if (!currentUser?.employeeId || currentUser.role === 'admin' || currentUser.role === 'client') {
      setHasActiveClockIn(true);
      return;
    }

    const q = query(
      collection(db, 'attendance'),
      where('employeeId', '==', currentUser.employeeId),
      where('status', '==', 'checked_in')
    );

    const unsub = onSnapshot(q, (snap) => {
      const isCheckedIn = !snap.empty;
      setHasActiveClockIn(isCheckedIn);
      if (!isCheckedIn && activeView !== 'my_shift') {
        setActiveView('my_shift');
      }
    }, (err) => {
      console.warn('[App] Error escuchando asistencia activa:', err);
    });

    return () => unsub();
  }, [currentUser?.employeeId, currentUser?.role]);

  useEffect(() => {
    updateSEOMetadata({
      restaurantName: settings?.restaurantName,
      slogan: settings?.slogan,
      logoUrl: settings?.logoUrl,
      restaurantAddress: settings?.restaurantAddress,
      restaurantPhone: settings?.restaurantPhone,
      brandColor: settings?.brandColor,
    });
  }, [
    settings?.restaurantName,
    settings?.slogan,
    settings?.logoUrl,
    settings?.restaurantAddress,
    settings?.restaurantPhone,
    settings?.brandColor,
  ]);

  const prevRoleRef = useRef<string | null>(null);

  useEffect(() => {
    if (currentUser?.role && currentUser.role !== prevRoleRef.current) {
      prevRoleRef.current = currentUser.role;
      if (currentUser.role === 'waiter') setActiveView('waiter');
      else if (currentUser.role === 'cook') setActiveView('kitchen');
      else if (currentUser.role === 'finance') setActiveView('caja');
      else if (currentUser.role === 'delivery') setActiveView('delivery_driver');
      else if (currentUser.role === 'admin') setActiveView('dashboard');
    }
  }, [currentUser?.role]);

  useEffect(() => {
    const restoreSession = (fbUser: any) => {
      const storedRole = localStorage.getItem('demo_role') || localStorage.getItem('demo_fallback_role') || fallbackRole;
      
      // If user has a valid authenticated staff role or active Firebase user
      if ((storedRole && storedRole !== 'client') || (fbUser && storedRole && storedRole !== 'client')) {
        const activeRole = (storedRole && storedRole !== 'client') ? storedRole : 'client';
        const storedName = localStorage.getItem('demo_user_name');
        const storedEmail = localStorage.getItem('demo_user_email') || '';
        const storedPin = localStorage.getItem('demo_user_pin') || '';
        
        let userName = storedName;
        if (!storedName) {
          if (activeRole === 'admin') userName = 'Thomas Zambrano';
          else if (activeRole === 'waiter') userName = 'Mesero';
          else if (activeRole === 'cook') userName = 'Cocina';
          else if (activeRole === 'client') userName = 'Cliente';
          else if (activeRole === 'finance') userName = 'Caja / Finanzas';
          else if (activeRole === 'delivery') userName = 'Repartidor';
          else userName = 'Colaborador';
        }

        const storedEmpId = localStorage.getItem('demo_employee_id') || ('employee-' + activeRole);

        setCurrentUser({
          id: fbUser?.uid || ('user-' + storedEmpId),
          uid: fbUser?.uid || ('user-' + storedEmpId),
          employeeId: storedEmpId,
          name: userName,
          role: activeRole as Role,
          email: storedEmail,
          pin: storedPin
        } as User & { uid: string; employeeId: string });
      } else {
        setCurrentUser(null);
      }
      setIsLoading(false);
    };

    // Immediately restore stored session so there is zero latency/flash on Vercel
    restoreSession(auth.currentUser);

    const unsubscribe = onAuthStateChanged(auth, (fbUser) => {
      restoreSession(fbUser);
    });

    const handleStorageChange = (e: StorageEvent) => {
      if (!e.key || e.key === 'demo_role' || e.key === 'demo_fallback_role' || e.key === 'demo_employee_id' || e.key === 'demo_user_email' || e.key === 'demo_user_name') {
        restoreSession(auth.currentUser);
      }
    };
    window.addEventListener('storage', handleStorageChange);

    return () => {
      unsubscribe();
      window.removeEventListener('storage', handleStorageChange);
    };
  }, [fallbackRole]);

  const handleLogout = () => {
    if (currentUser) {
      logAction('auth', currentUser.name, 'Cerró sesión', `Rol: ${currentUser.role.toUpperCase()}`);
    }
    localStorage.removeItem('demo_role');
    localStorage.removeItem('demo_fallback_role');
    localStorage.removeItem('demo_user_name');
    localStorage.removeItem('demo_user_email');
    localStorage.removeItem('demo_user_pin');
    localStorage.removeItem('demo_employee_id');
    localStorage.removeItem('tracked_delivery_session_id');
    setFallbackRole(null);
    signOut(auth);
    setCurrentUser(null);
  };

  const bgTheme = (settings as any)?.bgTheme || 'kinetic';
  const sidebarTheme = (settings as any)?.sidebarTheme || 'minimalist';
  const rawBrandColor = (settings as any)?.brandColor || localStorage.getItem('restaurant_brand_color') || '#2563eb';
  
  const isDarkApp = bgTheme === 'dark_luxury' || sidebarTheme === 'dark';

  useEffect(() => {
    const applyBrandVar = () => {
      const current = localStorage.getItem('restaurant_brand_color') || (settings as any)?.brandColor || '#2563eb';
      const normalized = (!current || current.toLowerCase() === '#ffffff' || current.toLowerCase() === '#fff' || current.toLowerCase() === 'white')
        ? '#2563eb'
        : current;
      document.documentElement.style.setProperty('--brand', normalized);
    };
    applyBrandVar();
    window.addEventListener('settings_updated', applyBrandVar);
    window.addEventListener('storage', applyBrandVar);
    return () => {
      window.removeEventListener('settings_updated', applyBrandVar);
      window.removeEventListener('storage', applyBrandVar);
    };
  }, [rawBrandColor]);

  useEffect(() => {
    if (isDarkApp) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDarkApp]);

  useKeyboardShortcuts({
    onOpenSearch: () => {
      setIsShortcutsOpen(false);
      setActiveNotifTab(null);
      setIsSearchOpen(true);
    },
    onOpenShortcuts: () => {
      setIsSearchOpen(false);
      setActiveNotifTab(null);
      setIsShortcutsOpen(true);
    },
    onViewChange: handleSelectView,
    currentUserRole: currentUser?.role
  });

  if (isLoading) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-[#F8F9FA]">
        <div className="w-12 h-12 border-4 border-black border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  const urlTableParam = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('table') : null;

  // Open Client Portal directly when scanning a table QR (?table=...) even if staff/admin is logged in,
  // or when unauthenticated / logged in as client.
  if (!currentUser || currentUser.role === 'client' || (Boolean(urlTableParam) && !bypassQrPortal)) {
    return (
      <div className="relative min-h-screen">
        {currentUser && currentUser.role !== 'client' && urlTableParam && (
          <div className="fixed bottom-4 left-4 z-[90]">
            <button
              type="button"
              onClick={() => {
                try {
                  const cleanUrl = new URL(window.location.href);
                  cleanUrl.searchParams.delete('table');
                  window.history.replaceState({}, '', cleanUrl.pathname + cleanUrl.search);
                } catch {}
                setBypassQrPortal(true);
              }}
              className="px-3.5 py-2 rounded-xl bg-slate-900/90 hover:bg-slate-950 text-white text-xs font-extrabold shadow-lg border border-white/15 backdrop-blur-sm cursor-pointer"
            >
              ← Volver al Panel Admin
            </button>
          </div>
        )}
        <ClientView onLogout={handleLogout} />
      </div>
    );
  }

  const isOperationalView = ['waiter', 'kitchen', 'caja', 'dashboard', 'chat', 'delivery_dispatch', 'delivery_driver'].includes(activeView);
  const isBlockedByClockIn = currentUser.role !== 'admin' && !hasActiveClockIn && isOperationalView;
  
  const appBgClass = isDarkApp 
    ? 'bg-[#090D16] text-slate-100' 
    : bgTheme === 'warm_silk' 
      ? 'bg-[#FAF7F2] text-slate-900' 
      : bgTheme === 'pure_white' 
        ? 'bg-[#FFFFFF] text-slate-900' 
        : 'bg-[#F8FAFC] text-slate-900';

  return (
    <div className={`flex flex-col md:flex-row h-screen h-[100dvh] overflow-hidden font-sans transition-colors ${appBgClass}`}>
      <Sidebar 
        role={currentUser.role} 
        onLogout={handleLogout} 
        activeView={activeView}
        onViewChange={handleSelectView}
        restaurantName={settings?.restaurantName || 'Mi Restaurante'}
        logoUrl={(settings as any)?.logoUrl || ''}
        slogan={(settings as any)?.slogan || (settings as any)?.tagline || 'ADMIN ERP · POS'}
        hasActiveClockIn={hasActiveClockIn}
      />
      
      {/* Right Content Column: Fixed Top Header + Main Content View */}
      <div className={`flex-1 flex flex-col min-w-0 h-full overflow-hidden transition-colors ${appBgClass}`}>
        {/* Global Superior Top Bar - Flush Edge to Edge */}
        <TopBar 
          onOpenSearch={() => {
            setIsShortcutsOpen(false);
            setActiveNotifTab(null);
            setIsSearchOpen(true);
          }} 
          onOpenShortcuts={() => {
            setIsSearchOpen(false);
            setActiveNotifTab(null);
            setIsShortcutsOpen(true);
          }}
          currentUser={currentUser}
          activeView={activeView}
          onViewChange={handleSelectView}
          restaurantName={settings?.restaurantName || 'Mi Restaurante'}
          logoUrl={(settings as any)?.logoUrl || ''}
        />
        
        <main className={`flex-1 flex flex-col min-w-0 w-full relative ${
          isInsideTable && !isSearchOpen && !isShortcutsOpen && !activeNotifTab
            ? 'p-0 overflow-hidden' 
            : activeView === 'kitchen' && !isSearchOpen && !isShortcutsOpen && !activeNotifTab
              ? 'overflow-auto p-2 sm:p-4 md:p-5 pb-6'
              : 'overflow-auto p-4 sm:p-6 md:p-7 pb-8'
        }`}>
        <NotificationManager
          currentUser={currentUser}
          onViewChange={handleSelectView}
          hideFloatingPill={true}
          panelTab={activeNotifTab}
          onPanelTabChange={(tab) => {
            if (tab) {
              setIsSearchOpen(false);
              setIsShortcutsOpen(false);
            }
            setActiveNotifTab(tab);
          }}
        />

        {isSearchOpen ? (
          <GlobalSearchModal 
            isOpen={isSearchOpen} 
            onClose={() => setIsSearchOpen(false)} 
            onViewChange={handleSelectView} 
          />
        ) : isShortcutsOpen ? (
          <KeyboardShortcutsModal 
            isOpen={isShortcutsOpen} 
            onClose={() => setIsShortcutsOpen(false)} 
            onViewChange={handleSelectView} 
          />
        ) : activeNotifTab ? null : isBlockedByClockIn ? (
          <div className="flex-1 flex items-center justify-center p-4 md:p-8">
            <div className="bg-white rounded-[32px] p-8 max-w-md w-full border border-slate-200 shadow-xl text-center space-y-6">
              <div className="w-16 h-16 bg-rose-100 text-rose-600 rounded-2xl flex items-center justify-center mx-auto shadow-sm">
                <Lock size={32} />
              </div>
              
              <div className="space-y-2">
                <span className="text-[10px] font-black uppercase tracking-widest text-rose-700 bg-rose-50 px-3 py-1 rounded-full border border-rose-200">
                  Acceso Restringido • Asistencia
                </span>
                <h2 className="text-xl font-black text-slate-900 pt-1">
                  Entrada Requerida (Clock In)
                </h2>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Hola <strong className="text-slate-800">{currentUser.name}</strong>. Para acceder a tus funciones de trabajo (<strong>{activeView.toUpperCase()}</strong>), primero debes registrar tu <strong>Fichaje de Entrada</strong> en el módulo de Asistencia.
                </p>
              </div>

              <div className="bg-slate-50 p-4 rounded-2xl text-left border border-slate-100 space-y-2 text-xs font-medium">
                <div className="flex justify-between text-slate-600">
                  <span>Empleado:</span>
                  <strong className="text-slate-900">{currentUser.name}</strong>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Rol de Trabajo:</span>
                  <strong className="text-slate-900 capitalize">{currentUser.role === 'waiter' ? 'Mesero' : currentUser.role === 'cook' ? 'Cocina / KDS' : currentUser.role === 'finance' ? 'Cajero / Finanzas' : currentUser.role}</strong>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Estado de Turno:</span>
                  <span className="font-extrabold text-rose-600 flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping" />
                    Sin Fichar Entrada
                  </span>
                </div>
              </div>

              <button
                onClick={() => setActiveView('my_shift')}
                className="w-full py-4 bg-slate-900 hover:bg-black text-white font-black rounded-2xl text-xs uppercase tracking-wider shadow-lg flex items-center justify-center gap-2 transition-all hover:scale-[1.01]"
              >
                <Clock size={16} className="text-amber-400" />
                <span>Ir a Mi Turno y Fichar Entrada</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            {activeView === 'dashboard' && (
              <DashboardView currentUser={currentUser} onViewChange={setActiveView} />
            )}
            {activeView === 'chat' && <ChatView currentUser={currentUser} />}
            {activeView === 'my_shift' && <MyShiftView currentUser={currentUser as any} />}
            
            {activeView === 'waiter' && <WaiterView currentUser={currentUser} />}
            {activeView === 'kitchen' && <KDSView currentUser={currentUser} />}
            {activeView === 'caja' && <CajaView currentUser={currentUser} onViewChange={setActiveView} />}
            {activeView === 'delivery_dispatch' && (currentUser.role === 'admin' || currentUser.role === 'finance') && (
              <DeliveryDispatchView currentUser={currentUser} onViewChange={setActiveView} />
            )}
            {activeView === 'delivery_driver' && (currentUser.role === 'delivery' || currentUser.role === 'admin') && (
              <DeliveryDriverView currentUser={currentUser} onViewChange={setActiveView} />
            )}
            {activeView === 'finance' && currentUser.role === 'admin' && <FinanceView />}
            {activeView === 'inventory' && currentUser.role === 'admin' && <InventoryView />}
            {activeView === 'analytics' && currentUser.role === 'admin' && <AdminView currentUser={currentUser} />}
            {activeView === 'crm' && currentUser.role === 'admin' && <CRMView />}
            {activeView === 'personal' && currentUser.role === 'admin' && <PersonalView />}
            {activeView === 'marketing' && currentUser.role === 'admin' && <MarketingView currentUser={currentUser} />}
            {activeView === 'kernel' && currentUser.role === 'admin' && <KernelView />}
            {activeView === 'menu_settings' && currentUser.role === 'admin' && <MenuSettingsView currentUser={currentUser} />}
          </>
        )}
      </main>
      </div>
    </div>
  );
}




