import React, { useState, useEffect, useMemo } from 'react';
import { 
  collection, 
  onSnapshot, 
  doc, 
  updateDoc 
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useRestaurantData } from '../hooks/useRestaurantData';
import { useCurrency } from '../context/CurrencyContext';
import { 
  Truck, 
  MapPin, 
  Phone, 
  User, 
  CheckCircle2, 
  AlertCircle, 
  Navigation, 
  MessageCircle, 
  DollarSign, 
  Wallet, 
  Clock, 
  Check, 
  X, 
  Sparkles,
  ArrowRight,
  ShieldCheck,
  LogOut
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { playClickSound, playCashSound, playSuccessSound, playErrorSound } from '../lib/audio';
import { logAction } from '../lib/logger';

interface DeliveryDriverViewProps {
  currentUser?: any;
  onViewChange?: (view: string) => void;
}

export default function DeliveryDriverView({ currentUser, onViewChange }: DeliveryDriverViewProps) {
  const { exchangeRate } = useRestaurantData();
  const { formatPrice, toBolivares, formatBs, currencySymbol, activeCurrency } = useCurrency();
  const activeRate = exchangeRate || 874.73;

  const [activeTab, setActiveTab] = useState<'active_runs' | 'wallet_history'>('active_runs');
  const [sessions, setSessions] = useState<any[]>([]);
  const [confirmingPaymentSession, setConfirmingPaymentSession] = useState<any | null>(null);
  
  // Payment declaration form state for cash/pago movil collected at doorstep
  const [collectedMethod, setCollectedMethod] = useState<'cash_usd' | 'cash_bs' | 'pago_movil'>('cash_usd');
  const [collectedAmountInput, setCollectedAmountInput] = useState('');
  const [collectedRefInput, setCollectedRefInput] = useState('');
  const [isSubmittingDelivery, setIsSubmittingDelivery] = useState(false);

  // Subscribe to delivery sessions assigned to this driver (or unassigned for admin viewing)
  useEffect(() => {
    const unsub = onSnapshot(collection(db, 'sessions'), (snap) => {
      const all: any[] = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      const myDeliveries = all.filter((s: any) => {
        if (s.status === 'cancelled' || s.deliveryStatus === 'cancelled') return false;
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
        const isDelivery = dType === 'delivery' || sType === 'delivery' || s.tableId === 'delivery' || (typeof s.tableId === 'string' && s.tableId.startsWith('delivery'));
        if (!isDelivery) return false;

        // If admin is viewing, show all active deliveries; otherwise filter by current employee/driver ID or name
        if (currentUser?.role === 'admin') return true;

        const matchesId = s.assignedDriverId === currentUser?.employeeId || s.assignedDriverId === currentUser?.id;
        const matchesName = s.assignedDriverName && currentUser?.name && s.assignedDriverName.toLowerCase() === currentUser.name.toLowerCase();
        return matchesId || matchesName;
      });

      myDeliveries.sort((a: any, b: any) => {
        const timeA = new Date(a.deliveryDispatchedAt || a.createdAt || 0).getTime();
        const timeB = new Date(b.deliveryDispatchedAt || b.createdAt || 0).getTime();
        return timeB - timeA;
      });

      setSessions(myDeliveries);
    });

    return () => unsub();
  }, [currentUser]);

  // Active runs (not delivered yet)
  const activeRuns = useMemo(() => {
    return sessions.filter(s => s.status === 'active' && s.deliveryStatus !== 'delivered');
  }, [sessions]);

  // Completed deliveries for today
  const completedDeliveries = useMemo(() => {
    const todayStr = new Date().toDateString();
    return sessions.filter(s => {
      const isDone = s.deliveryStatus === 'delivered' || s.status === 'completed';
      if (!isDone) return false;
      const ts = s.deliveryDeliveredAt || s.payment?.timestamp || s.completedAt || s.createdAt || s.startTime;
      if (!ts) return false;
      const d = new Date(ts);
      return !Number.isNaN(d.getTime()) && d.toDateString() === todayStr;
    });
  }, [sessions]);

  // Total cash collected by driver currently in wallet/pocket
  const totalCashInPocketUSD = useMemo(() => {
    return completedDeliveries
      .filter(s => !s.driverSettledWithCashier)
      .reduce((sum, s) => {
        const amt = Number(s.driverCollectedAmount || (s.paymentMethod === 'cash' || s.paymentMethod === 'efectivo' ? s.totalAmount : 0)) || 0;
        return sum + amt;
      }, 0);
  }, [completedDeliveries]);

  // Start navigation (in_transit)
  const handleStartRun = async (session: any) => {
    playClickSound();
    try {
      await updateDoc(doc(db, 'sessions', session.id), {
        deliveryStatus: 'in_transit'
      });
      playSuccessSound();
    } catch (err) {
      console.error(err);
      playErrorSound();
    }
  };

  // Open delivery confirmation modal
  const handleOpenDeliveryModal = (session: any) => {
    playClickSound();
    const isPaid = session.paymentStatus === 'validated';
    if (isPaid) {
      // Direct completion without payment declaration needed
      executeCompleteDelivery(session, 'already_paid', session.totalAmount || 0, '');
    } else {
      setConfirmingPaymentSession(session);
      setCollectedMethod('cash_usd');
      setCollectedAmountInput(String(session.totalAmount || session.totalUSD || 0));
      setCollectedRefInput('');
    }
  };

  // Execute delivery completion
  const executeCompleteDelivery = async (
    session: any, 
    method: 'cash_usd' | 'cash_bs' | 'pago_movil' | 'already_paid', 
    amount: number, 
    reference: string
  ) => {
    setIsSubmittingDelivery(true);
    try {
      const updatePayload: any = {
        deliveryStatus: 'delivered',
        deliveryDeliveredAt: new Date().toISOString(),
        status: 'completed',
        driverCollectedAmount: method === 'already_paid' ? 0 : amount,
        driverCollectedMethod: method,
        driverCollectedRef: reference.trim() || null,
        driverSettledWithCashier: method === 'already_paid' // Already settled if no cash was taken in street
      };

      if (session.paymentStatus !== 'validated') {
        updatePayload.paymentStatus = 'validated';
        updatePayload.paymentMethod = method === 'cash_usd' ? 'cash' : method === 'cash_bs' ? 'efectivo_bs' : 'pago_movil';
        updatePayload.paymentReference = reference.trim() || 'COBRADO_EN_CALLE';
      }

      await updateDoc(doc(db, 'sessions', session.id), {
        ...updatePayload
      });

      await logAction('order', currentUser?.name || 'Repartidor', 'Completó entrega delivery', `Pedido #${session.orderNumber || session.id.slice(-4)} entregado al cliente`);

      playCashSound();
      setConfirmingPaymentSession(null);
    } catch (err) {
      console.error(err);
      playErrorSound();
      alert('Error confirmando la entrega del pedido.');
    } finally {
      setIsSubmittingDelivery(false);
    }
  };

  return (
    <div className="w-full max-w-2xl mx-auto flex-1 flex flex-col space-y-5 pb-24 min-h-full px-2 sm:px-4">
      {/* Driver Mobile Top Banner */}
      <div className="bg-slate-900 text-white rounded-[28px] p-5 shadow-lg border border-slate-800 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-12 h-12 rounded-2xl bg-amber-500 text-slate-950 flex items-center justify-center font-black text-xl shrink-0 shadow-md">
            🛵
          </div>
          <div className="min-w-0">
            <span className="text-[10px] font-black uppercase tracking-wider text-amber-400 block truncate">
              Panel del Repartidor
            </span>
            <h2 className="text-lg font-black tracking-tight text-white truncate leading-tight">
              {currentUser?.name || 'Repartidor'}
            </h2>
            <div className="flex items-center gap-2 mt-0.5">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <span className="text-[11px] font-bold text-slate-300">En Turno Activo</span>
            </div>
          </div>
        </div>

        {/* Pocket Cash Indicator */}
        <div className="text-right shrink-0 bg-white/10 px-3.5 py-2 rounded-2xl border border-white/10">
          <span className="text-[9px] uppercase font-bold text-slate-400 block tracking-wider">En Bolsillo</span>
          <span className="font-mono font-black text-emerald-400 text-base block">
            {formatPrice(totalCashInPocketUSD)}
          </span>
        </div>
      </div>

      {/* Primary Toggle Tabs (Large Touch Hitboxes) */}
      <div className="grid grid-cols-2 gap-2 bg-slate-100 p-1.5 rounded-2xl border border-slate-200/80">
        <button
          onClick={() => {
            playClickSound();
            setActiveTab('active_runs');
          }}
          className={`py-3 px-4 rounded-xl font-black text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2 cursor-pointer ${
            activeTab === 'active_runs'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600 hover:text-slate-950'
          }`}
        >
          <Truck size={16} className={activeTab === 'active_runs' ? 'text-amber-500' : 'text-slate-400'} />
          <span>Mis Entregas ({activeRuns.length})</span>
        </button>

        <button
          onClick={() => {
            playClickSound();
            setActiveTab('wallet_history');
          }}
          className={`py-3 px-4 rounded-xl font-black text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2 cursor-pointer ${
            activeTab === 'wallet_history'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600 hover:text-slate-950'
          }`}
        >
          <Wallet size={16} className={activeTab === 'wallet_history' ? 'text-emerald-500' : 'text-slate-400'} />
          <span>Mi Billetera ({completedDeliveries.length})</span>
        </button>
      </div>

      {/* TAB 1: ACTIVE RUNS */}
      {activeTab === 'active_runs' && (
        <div className="space-y-4">
          {activeRuns.length === 0 ? (
            <div className="bg-white rounded-[32px] p-10 text-center border border-slate-100 shadow-sm space-y-3">
              <CheckCircle2 size={48} className="text-emerald-500 mx-auto" />
              <h3 className="font-black text-slate-900 text-base">¡Sin entregas pendientes!</h3>
              <p className="text-slate-400 text-xs max-w-sm mx-auto">
                No tienes pedidos asignados en este momento. Cuando el cajero te asigne un delivery, sonará la alerta y aparecerá aquí automáticamente.
              </p>
            </div>
          ) : (
            activeRuns.map(session => {
              const totalUSD = session.totalAmount || session.totalUSD || 0;
              const totalBs = totalUSD * activeRate;
              const orderNum = session.orderNumber || session.id.slice(-4).toUpperCase();
              const isPaid = session.paymentStatus === 'validated';
              const isInTransit = session.deliveryStatus === 'in_transit';
              const cleanCustomerPhone = session.customerPhone ? session.customerPhone.replace(/[^0-9]/g, '') : '';
              const mapsUrl = session.whatsappLocation || `https://maps.google.com/?q=${encodeURIComponent(session.customerAddress || 'Caracas')}`;
              
              const whatsappGreeting = `¡Hola ${session.customerName || ''}! Soy tu repartidor de Q' Sandwich y voy en camino con tu pedido #${orderNum}.`;

              return (
                <div 
                  key={session.id}
                  className="bg-white rounded-[28px] p-5 border border-slate-200/90 shadow-md space-y-4 relative overflow-hidden"
                >
                  {/* Status header indicator */}
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-black text-base text-slate-950 bg-slate-100 px-3 py-1 rounded-xl">
                      #{orderNum}
                    </span>
                    <span className={`text-[10px] font-black px-3 py-1 rounded-full uppercase tracking-wider flex items-center gap-1.5 ${
                      isInTransit 
                        ? 'bg-indigo-100 text-indigo-900 border border-indigo-200 animate-pulse' 
                        : 'bg-amber-100 text-amber-900 border border-amber-200'
                    }`}>
                      <Truck size={12} />
                      {isInTransit ? 'En Camino / En Ruta' : 'Asignado (Listo en tienda)'}
                    </span>
                  </div>

                  {/* Customer Information Card */}
                  <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="font-black text-sm text-slate-900 flex items-center gap-1.5">
                        <User size={15} className="text-slate-500" />
                        {session.customerName || 'Cliente'}
                      </span>
                      {session.customerPhone && (
                        <span className="font-mono font-bold text-xs text-slate-500">
                          {session.customerPhone}
                        </span>
                      )}
                    </div>

                    <div className="border-t border-slate-200/70 pt-2 space-y-1">
                      <p className="text-xs text-slate-700 font-semibold leading-snug flex items-start gap-1.5">
                        <MapPin size={16} className="text-rose-500 shrink-0 mt-0.5" />
                        <span>{session.customerAddress || 'Dirección de entrega'}</span>
                      </p>
                      {session.deliveryReference && (
                        <p className="text-[11px] text-amber-950 font-bold bg-amber-50 p-2 rounded-xl border border-amber-100">
                          Ref: {session.deliveryReference}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Payment Instructions Banner */}
                  <div className={`p-4 rounded-2xl border text-xs ${
                    isPaid 
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-950' 
                      : 'bg-amber-50 border-amber-300 text-amber-950'
                  }`}>
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-black uppercase text-[10px] tracking-wider flex items-center gap-1">
                        {isPaid ? (
                          <>
                            <CheckCircle2 size={13} className="text-emerald-600" />
                            <span>PAGADO PREVIAMENTE (NO COBRAR)</span>
                          </>
                        ) : (
                          <>
                            <AlertCircle size={13} className="text-amber-600" />
                            <span>COBRAR EN LA ENTREGA</span>
                          </>
                        )}
                      </span>
                      <span className="font-mono font-black text-sm">
                        {formatPrice(totalUSD)}
                      </span>
                    </div>
                    {!isPaid && (
                      <p className="text-[11px] font-bold text-amber-900">
                        Equivalente: <strong>{formatBs(toBolivares(totalUSD))}</strong> (Efectivo o Pago Móvil).
                      </p>
                    )}
                  </div>

                  {/* Direct Contact & GPS Navigation Buttons (44px min touch height) */}
                  <div className="grid grid-cols-3 gap-2">
                    <a
                      href={mapsUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="py-3 px-2 bg-slate-900 hover:bg-black text-white rounded-xl font-bold text-xs flex flex-col items-center justify-center gap-1 shadow-xs text-center cursor-pointer min-h-[48px]"
                    >
                      <Navigation size={16} className="text-amber-400" />
                      <span className="text-[10px] leading-tight">Ver en Maps</span>
                    </a>

                    {session.customerPhone && (
                      <a
                        href={`https://wa.me/${cleanCustomerPhone.startsWith('58') ? cleanCustomerPhone : `58${cleanCustomerPhone.replace(/^0/, '')}`}?text=${encodeURIComponent(whatsappGreeting)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="py-3 px-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs flex flex-col items-center justify-center gap-1 shadow-xs text-center cursor-pointer min-h-[48px]"
                      >
                        <MessageCircle size={16} />
                        <span className="text-[10px] leading-tight">WhatsApp</span>
                      </a>
                    )}

                    {session.customerPhone && (
                      <a
                        href={`tel:${session.customerPhone}`}
                        className="py-3 px-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl font-bold text-xs flex flex-col items-center justify-center gap-1 text-center cursor-pointer min-h-[48px]"
                      >
                        <Phone size={16} />
                        <span className="text-[10px] leading-tight">Llamar</span>
                      </a>
                    )}
                  </div>

                  {/* Main Action Progression Buttons */}
                  <div className="pt-2">
                    {!isInTransit ? (
                      <button
                        onClick={() => handleStartRun(session)}
                        className="w-full py-4 bg-indigo-600 hover:bg-indigo-700 text-white font-black rounded-2xl text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/25 transition-all active:scale-[0.98] cursor-pointer min-h-[50px]"
                      >
                        <Truck size={18} />
                        <span>Iniciar Ruta (Voy en Camino)</span>
                      </button>
                    ) : (
                      <button
                        onClick={() => handleOpenDeliveryModal(session)}
                        className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-2xl text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/25 transition-all active:scale-[0.98] cursor-pointer min-h-[50px]"
                      >
                        <CheckCircle2 size={18} />
                        <span>{isPaid ? 'Confirmar Entrega Realizada' : 'Declarar Cobro & Entregar'}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 2: WALLET & SHIFT SETTLEMENT */}
      {activeTab === 'wallet_history' && (
        <div className="space-y-4">
          {/* Wallet summary card */}
          <div className="bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 text-white rounded-[32px] p-6 shadow-xl space-y-4 border border-slate-800">
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <div>
                <span className="text-[10px] uppercase font-black text-amber-400 tracking-wider block">
                  Billetera del Turno
                </span>
                <h3 className="text-xl font-black text-white">Efectivo por Entregar en Caja</h3>
              </div>
              <div className="w-12 h-12 bg-white/10 rounded-2xl flex items-center justify-center text-amber-400 font-bold">
                <Wallet size={24} />
              </div>
            </div>

            <div className="space-y-1">
              <div className="text-4xl font-black text-emerald-400 font-mono tracking-tight">
                {formatPrice(totalCashInPocketUSD)}
              </div>
              <div className="text-sm font-bold text-slate-300 font-mono">
                {formatBs(toBolivares(totalCashInPocketUSD))}
              </div>
            </div>

            <div className="pt-2 text-xs text-slate-400 leading-relaxed border-t border-white/10">
              {totalCashInPocketUSD > 0 ? (
                <p>
                  🛵 Al regresar a la tienda, acércate al cajero para liquidar este monto con el botón de <strong>Arqueo de Repartidores</strong>.
                </p>
              ) : (
                <p className="text-emerald-400 font-bold">
                  ✓ Estás al día. No tienes efectivo de pedidos pendiente por entregar en caja.
                </p>
              )}
            </div>
          </div>

          {/* Delivered list history */}
          <div className="bg-white rounded-[28px] p-5 border border-slate-100 shadow-sm space-y-3">
            <h4 className="font-bold text-slate-900 text-sm">Entregas Completadas ({completedDeliveries.length})</h4>
            
            {completedDeliveries.length === 0 ? (
              <p className="text-slate-400 text-xs italic py-4 text-center">No has completado entregas en este turno aún.</p>
            ) : (
              <div className="space-y-2">
                {completedDeliveries.map(s => {
                  const amt = s.driverCollectedAmount || 0;
                  const isSettled = s.driverSettledWithCashier;
                  const timeStr = s.deliveryDeliveredAt ? new Date(s.deliveryDeliveredAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';

                  return (
                    <div key={s.id} className="p-3.5 bg-slate-50 rounded-2xl border border-slate-100 flex items-center justify-between text-xs">
                      <div>
                        <div className="font-black text-slate-900">#{s.orderNumber || s.id.slice(-4)} • {s.customerName}</div>
                        <div className="text-[10px] text-slate-400">{timeStr} • {s.customerAddress?.slice(0, 30)}...</div>
                      </div>
                      <div className="text-right">
                        <span className="font-mono font-black text-slate-900 block">{formatPrice(Number(s.totalAmount || 0))}</span>
                        {isSettled ? (
                          <span className="text-[9px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full">
                            Liquidado
                          </span>
                        ) : amt > 0 ? (
                          <span className="text-[9px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full">
                            En Bolsillo
                          </span>
                        ) : (
                          <span className="text-[9px] font-bold text-slate-500 bg-slate-200 px-2 py-0.5 rounded-full">
                            Pagado Digital
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL / BOTTOM SHEET: DECLARAR COBRO AL ENTREGAR */}
      <AnimatePresence>
        {confirmingPaymentSession && (
          <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
            <motion.div
              initial={{ y: '100%', opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: '100%', opacity: 0 }}
              transition={{ type: 'spring', damping: 28, stiffness: 300 }}
              className="bg-white rounded-t-[32px] sm:rounded-[32px] p-6 w-full max-w-md shadow-2xl space-y-5 border border-slate-100"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <span className="text-[10px] font-black uppercase text-amber-700 bg-amber-50 px-2.5 py-0.5 rounded-full">
                    Cobro en Calle
                  </span>
                  <h3 className="font-black text-lg text-slate-900 mt-1">Declarar Cobro de Pedido</h3>
                </div>
                <button
                  onClick={() => setConfirmingPaymentSession(null)}
                  className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Amount to collect display */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/80 text-center">
                <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">Monto a Cobrar</span>
                <div className="text-3xl font-black text-slate-900 font-mono mt-0.5">
                  {formatPrice(Number(confirmingPaymentSession.totalAmount || 0))}
                </div>
                <div className="text-xs font-bold text-slate-500 font-mono mt-1">
                  {formatBs(toBolivares(Number(confirmingPaymentSession.totalAmount || 0)))}
                </div>
              </div>

              {/* Payment Method Selector */}
              <div className="space-y-2">
                <label className="text-[10px] font-black uppercase text-slate-400 block tracking-wider">
                  ¿Cómo te pagó el cliente?
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'cash_usd', label: `Efectivo ${activeCurrency}`, icon: '💵' },
                    { id: 'cash_bs', label: 'Efectivo Bs.', icon: '🇻🇪' },
                    { id: 'pago_movil', label: 'Pago Móvil', icon: '📱' }
                  ].map(m => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setCollectedMethod(m.id as any)}
                      className={`p-3 rounded-2xl text-xs font-bold border transition-all text-center flex flex-col items-center gap-1 cursor-pointer ${
                        collectedMethod === m.id
                          ? 'bg-slate-900 text-white border-slate-900 shadow-md'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <span className="text-base">{m.icon}</span>
                      <span className="text-[10px] leading-tight">{m.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Reference input if pago móvil */}
              {collectedMethod === 'pago_movil' && (
                <div>
                  <label className="text-[10px] font-black uppercase text-slate-400 block mb-1">
                    Últimos 4 o 6 dígitos de Referencia:
                  </label>
                  <input
                    type="text"
                    value={collectedRefInput}
                    onChange={(e) => setCollectedRefInput(e.target.value)}
                    placeholder="Ej. 849201"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-xs font-bold outline-none focus:border-black font-mono"
                  />
                </div>
              )}

              {/* Submit Button */}
              <button
                type="button"
                onClick={() => executeCompleteDelivery(
                  confirmingPaymentSession, 
                  collectedMethod, 
                  Number(collectedAmountInput) || confirmingPaymentSession.totalAmount || 0, 
                  collectedRefInput
                )}
                disabled={isSubmittingDelivery}
                className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-2xl text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/30 transition-all cursor-pointer disabled:opacity-50 min-h-[50px]"
              >
                <CheckCircle2 size={18} />
                <span>{isSubmittingDelivery ? 'Registrando...' : 'Confirmar Cobro y Entrega'}</span>
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
