import React, { useState, useEffect, useMemo } from 'react';
import { 
  collection, 
  onSnapshot, 
  doc, 
  updateDoc, 
  addDoc, 
  query, 
  where 
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useRestaurantData } from '../hooks/useRestaurantData';
import { useCurrency } from '../context/CurrencyContext';
import { 
  Truck, 
  Clock, 
  MapPin, 
  Phone, 
  User, 
  CheckCircle2, 
  AlertCircle, 
  Send, 
  ExternalLink, 
  DollarSign, 
  Wallet, 
  ShieldCheck, 
  Check, 
  RefreshCw, 
  ShoppingBag,
  ArrowRight,
  MessageCircle,
  Navigation,
  Sparkles,
  Inbox,
  UserCheck
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { playClickSound, playCashSound, playSuccessSound, playErrorSound } from '../lib/audio';
import { logAction } from '../lib/logger';
import ERPPageHeader from '../components/ERPPageHeader';
import ERPSubMenuTabs from '../components/ERPSubMenuTabs';

interface DeliveryDispatchViewProps {
  currentUser?: any;
  onViewChange?: (view: string) => void;
}

export default function DeliveryDispatchView({ currentUser, onViewChange }: DeliveryDispatchViewProps) {
  const { exchangeRate, settings } = useRestaurantData();
  const { formatPrice, toBolivares, formatBs, currencySymbol, activeCurrency } = useCurrency();
  const activeRate = exchangeRate || 874.73;

  const [sessions, setSessions] = useState<any[]>([]);
  const [drivers, setDrivers] = useState<any[]>([]);
  const [otherStaff, setOtherStaff] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState<'pending' | 'in_transit' | 'delivered' | 'settlement'>('pending');
  const [selectedDriverMap, setSelectedDriverMap] = useState<{ [sessionId: string]: string }>({});
  const [customDriverMap, setCustomDriverMap] = useState<{ [sessionId: string]: { name: string; phone: string } }>({});
  const [isDispatchingId, setIsDispatchingId] = useState<string | null>(null);
  const [isSettlingDriverId, setIsSettlingDriverId] = useState<string | null>(null);

  // Strict predicate: ONLY real delivery orders that require dispatch (excludes Pick Up / Para Llevar, mesas, and cancelled)
  const isStrictDeliveryForDispatch = (s: any) => {
    if (!s || s.status === 'cancelled' || s.deliveryStatus === 'cancelled') return false;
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
    if (dType === 'delivery') return true;
    return (
      sType === 'delivery' ||
      s.tableId === 'delivery' ||
      (typeof s.tableId === 'string' && s.tableId.startsWith('delivery'))
    );
  };

  // Subscribe to real delivery sessions in real time
  useEffect(() => {
    const unsub = onSnapshot(collection(db, 'sessions'), (snap) => {
      const all: any[] = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      const deliveryList = all.filter(isStrictDeliveryForDispatch);
      // Sort newest first
      deliveryList.sort((a: any, b: any) => {
        const timeA = new Date(a.createdAt || a.startTime || 0).getTime();
        const timeB = new Date(b.createdAt || b.startTime || 0).getTime();
        return timeB - timeA;
      });
      setSessions(deliveryList);
    });
    return () => unsub();
  }, []);

  // Subscribe to employees with role 'delivery' and fallback active staff
  useEffect(() => {
    const unsub = onSnapshot(collection(db, 'employees'), (snap) => {
      const allEmployees: any[] = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      const activeEmployees = allEmployees.filter((e: any) => e.status !== 'inactive');
      const deliveryDrivers = activeEmployees.filter((e: any) => e.role === 'delivery');
      const fallbackStaff = activeEmployees.filter((e: any) => e.role !== 'delivery');
      setDrivers(deliveryDrivers);
      setOtherStaff(fallbackStaff);
    });
    return () => unsub();
  }, []);

  // Filtered lists (only active/today deliveries)
  const pendingDeliveries = useMemo(() => {
    return sessions.filter(
      s => s.status === 'active' && (!s.deliveryStatus || s.deliveryStatus === 'unassigned' || s.deliveryStatus === 'pending')
    );
  }, [sessions]);

  const inTransitDeliveries = useMemo(() => {
    return sessions.filter(
      s => s.status === 'active' && (s.deliveryStatus === 'assigned' || s.deliveryStatus === 'in_transit')
    );
  }, [sessions]);

  const deliveredToday = useMemo(() => {
    const todayStr = new Date().toDateString();
    return sessions.filter(s => {
      const isDelivered = s.deliveryStatus === 'delivered' || (s.status === 'completed' && s.deliveryStatus !== 'cancelled');
      if (!isDelivered) return false;
      const ts = s.deliveryDeliveredAt || s.payment?.timestamp || s.completedAt || s.createdAt || s.startTime;
      if (!ts) return false;
      const d = new Date(ts);
      return !Number.isNaN(d.getTime()) && d.toDateString() === todayStr;
    });
  }, [sessions]);

  // Group delivered sessions by driver for the settlement/wallet audit tab (only orders with an assigned driver or unsettled cash)
  const driverSettlements = useMemo(() => {
    const map: { [driverId: string]: { driverName: string; driverPhone?: string; sessions: any[]; totalCashUSD: number; totalUnsettledUSD: number } } = {};

    deliveredToday.forEach(s => {
      const collectedAmount = Number(s.driverCollectedAmount || (s.paymentMethod === 'cash' || s.paymentMethod === 'efectivo' ? s.totalAmount : 0)) || 0;
      if (!s.assignedDriverId && !s.assignedDriverName && collectedAmount <= 0) return;

      const driverId = s.assignedDriverId || 'unknown';
      const driverName = s.assignedDriverName || 'Repartidor No Registrado';
      const driverPhone = s.assignedDriverPhone || '';

      if (!map[driverId]) {
        map[driverId] = {
          driverName,
          driverPhone,
          sessions: [],
          totalCashUSD: 0,
          totalUnsettledUSD: 0
        };
      }

      map[driverId].sessions.push(s);
      map[driverId].totalCashUSD += collectedAmount;

      if (!s.driverSettledWithCashier && collectedAmount > 0) {
        map[driverId].totalUnsettledUSD += collectedAmount;
      }
    });

    return Object.entries(map).map(([driverId, data]) => ({
      driverId,
      ...data
    }));
  }, [deliveredToday]);

  // WhatsApp Message Generator
  const generateWhatsAppMessage = (session: any, driverName: string) => {
    const orderNum = session.orderNumber || session.id.slice(-4).toUpperCase();
    const customer = session.customerName || 'Cliente';
    const phone = session.customerPhone || 'Sin teléfono';
    const address = session.customerAddress || 'Retiro o dirección no especificada';
    const reference = session.deliveryReference ? `\n📌 *Punto de Ref:* ${session.deliveryReference}` : '';
    const mapsLink = session.whatsappLocation || `https://maps.google.com/?q=${encodeURIComponent(address)}`;
    
    const totalAmount = session.totalAmount || session.totalUSD || 0;
    const isAlreadyPaid = session.paymentStatus === 'validated';
    
    let paymentText = '';
    if (isAlreadyPaid) {
      paymentText = `✅ *PAGADO PREVIAMENTE* (No cobrar al cliente)\nMétodo: ${session.paymentMethod || 'Pago Móvil / Transferencia'}`;
    } else {
      paymentText = `⚠️ *COBRAR AL ENTREGAR:*\n💵 Total: *${formatPrice(totalAmount)}* (${formatBs(toBolivares(totalAmount))})\n(Acepta Efectivo ${activeCurrency}/Bs o Pago Móvil)`;
    }

    let itemsText = '';
    if (session.accounts && session.accounts[0]) {
      itemsText = `\n🍔 *Detalle del Pedido:* Consulta comanda o ticket térmico de despacho.`;
    }

    return `🛵 *DESPACHO DE DELIVERY #${orderNum}* - Q' Sandwich
━━━━━━━━━━━━━━━━━━━━
Hola *${driverName}*, tienes un nuevo pedido asignado para entregar:

👤 *Cliente:* ${customer}
📞 *Teléfono:* ${phone}
📍 *Dirección:* ${address}${reference}
🗺️ *Ruta Google Maps:* ${mapsLink}
━━━━━━━━━━━━━━━━━━━━
💰 *ESTADO DE PAGO:*
${paymentText}
━━━━━━━━━━━━━━━━━━━━
Buen viaje y conduce con precaución. Al entregar, confírmalo en tu panel móvil.`;
  };

  // Dispatch Action
  const handleAssignAndDispatch = async (session: any) => {
    const selectedDriverId = selectedDriverMap[session.id] || session.assignedDriverId || (drivers.length === 0 ? '__custom__' : '');
    if (!selectedDriverId) {
      alert('Por favor selecciona un repartidor antes de despachar.');
      return;
    }

    let resolvedDriverId = selectedDriverId;
    let driverName = 'Repartidor';
    let rawPhone = '';

    if (selectedDriverId === '__custom__') {
      const custom = customDriverMap[session.id];
      const customName = custom?.name?.trim() || '';
      if (!customName) {
        alert('Ingresa el nombre del repartidor o motorizado externo para despachar.');
        return;
      }
      resolvedDriverId = `ext_${customName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
      driverName = customName;
      rawPhone = custom?.phone?.trim() || '';
    } else {
      const driver = [...drivers, ...otherStaff].find(d => d.id === selectedDriverId);
      driverName = driver ? driver.name : 'Repartidor';
      rawPhone = driver?.phone || '';
    }

    const driverPhone = rawPhone ? rawPhone.replace(/[^0-9]/g, '') : '';

    setIsDispatchingId(session.id);
    playClickSound();

    try {
      await updateDoc(doc(db, 'sessions', session.id), {
        assignedDriverId: resolvedDriverId,
        assignedDriverName: driverName,
        assignedDriverPhone: rawPhone,
        deliveryStatus: 'in_transit',
        deliveryDispatchedAt: new Date().toISOString()
      });

      await logAction('order', currentUser?.name || 'Cajero', 'Despachó pedido delivery', `Pedido #${session.orderNumber || session.id.slice(-4)} asignado a ${driverName}`);

      playSuccessSound();

      // Open WhatsApp directly to driver if phone available
      const message = generateWhatsAppMessage(session, driverName);
      if (driverPhone) {
        const cleanPhone = driverPhone.startsWith('58') ? driverPhone : `58${driverPhone.replace(/^0/, '')}`;
        window.open(`https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`, '_blank');
      } else {
        // Fallback: prompt or copy
        window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(message)}`, '_blank');
      }
    } catch (err) {
      console.error('Error dispatching delivery:', err);
      playErrorSound();
      alert('Error al despachar el pedido delivery.');
    } finally {
      setIsDispatchingId(null);
    }
  };

  // Settle driver wallet in cash drawer
  const handleSettleDriverWallet = async (driverData: any) => {
    if (driverData.totalUnsettledUSD <= 0) {
      alert('Este repartidor no tiene efectivo pendiente por liquidar.');
      return;
    }

    const formattedAmount = formatPrice(driverData.totalUnsettledUSD);
    const confirmMsg = `¿Confirmas que recibiste ${formattedAmount} en efectivo de ${driverData.driverName}? Este monto ingresará automáticamente al arqueo de caja.`;
    if (!confirm(confirmMsg)) return;

    setIsSettlingDriverId(driverData.driverId);
    playClickSound();

    try {
      // Mark all sessions as settled
      const unsettledSessions = driverData.sessions.filter((s: any) => !s.driverSettledWithCashier && (s.driverCollectedAmount > 0 || s.paymentMethod === 'cash'));
      
      for (const s of unsettledSessions) {
        await updateDoc(doc(db, 'sessions', s.id), {
          driverSettledWithCashier: true,
          driverSettledAt: new Date().toISOString(),
          driverSettledBy: currentUser?.name || 'Cajero'
        });
      }

      // Automatically register income in Finance / Cashier drawer
      await addDoc(collection(db, 'finance_entries'), {
        type: 'income',
        category: 'Cobranza Delivery',
        amount: driverData.totalUnsettledUSD,
        description: `Liquidación de Billetera Delivery: ${driverData.driverName} (${unsettledSessions.length} pedidos entregados)`,
        timestamp: new Date().toISOString(),
        isFiscal: false,
        paymentMethod: 'cash',
        driverId: driverData.driverId
      });

      await logAction('finance', currentUser?.name || 'Cajero', 'Liquidó billetera de repartidor', `Recibió ${formattedAmount} de ${driverData.driverName}`);

      playCashSound();
      alert(`✅ Billetera de ${driverData.driverName} liquidada con éxito por ${formattedAmount}.`);
    } catch (err) {
      console.error('Error settling driver wallet:', err);
      playErrorSound();
      alert('Error al liquidar la billetera del repartidor.');
    } finally {
      setIsSettlingDriverId(null);
    }
  };

  return (
    <div className="w-full space-y-5 pb-20">
      <ERPPageHeader
        icon={<Truck size={20} />}
        iconBg="bg-amber-50 text-amber-600 border-amber-100/80"
        title="Despacho & Deliverys"
        subtitle="Asignación de repartidores, rutas WhatsApp y arqueo de efectivo"
        actions={
          <div className="flex items-center gap-2.5 bg-white px-3.5 py-2 rounded-xl border border-slate-200/80 shadow-2xs shrink-0">
            <div className="w-7 h-7 rounded-lg bg-amber-50 text-amber-600 border border-amber-100 flex items-center justify-center font-extrabold text-xs tabular-nums">
              {drivers.length}
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block leading-tight">Repartidores</span>
              <span className="text-xs font-bold text-slate-800">Flota activa</span>
            </div>
          </div>
        }
      />

      {/* KPI Cards Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
        <div
          onClick={() => setActiveTab('pending')}
          className={`p-4 rounded-2xl border transition-all cursor-pointer shadow-2xs ${
            activeTab === 'pending' ? 'bg-amber-50/70 border-amber-300 ring-1 ring-amber-200' : 'bg-white border-slate-200/80 hover:border-amber-200'
          }`}
        >
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[10px] font-bold uppercase text-amber-800 tracking-wider">Por Despachar</span>
            <Clock size={15} className="text-amber-500" />
          </div>
          <div className="text-2xl font-extrabold text-slate-900 tabular-nums">{pendingDeliveries.length}</div>
          <span className="text-[11px] text-slate-400 font-medium block mt-0.5">Esperando repartidor</span>
        </div>

        <div
          onClick={() => setActiveTab('in_transit')}
          className={`p-4 rounded-2xl border transition-all cursor-pointer shadow-2xs ${
            activeTab === 'in_transit' ? 'bg-blue-50/70 border-blue-300 ring-1 ring-blue-200' : 'bg-white border-slate-200/80 hover:border-blue-200'
          }`}
        >
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[10px] font-bold uppercase text-blue-800 tracking-wider">En Ruta</span>
            <Truck size={15} className="text-blue-600" />
          </div>
          <div className="text-2xl font-extrabold text-blue-700 tabular-nums">{inTransitDeliveries.length}</div>
          <span className="text-[11px] text-slate-400 font-medium block mt-0.5">Repartidores en calle</span>
        </div>

        <div
          onClick={() => setActiveTab('delivered')}
          className={`p-4 rounded-2xl border transition-all cursor-pointer shadow-2xs ${
            activeTab === 'delivered' ? 'bg-emerald-50/70 border-emerald-300 ring-1 ring-emerald-200' : 'bg-white border-slate-200/80 hover:border-emerald-200'
          }`}
        >
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[10px] font-bold uppercase text-emerald-800 tracking-wider">Entregados Hoy</span>
            <CheckCircle2 size={15} className="text-emerald-500" />
          </div>
          <div className="text-2xl font-extrabold text-emerald-700 tabular-nums">{deliveredToday.length}</div>
          <span className="text-[11px] text-slate-400 font-medium block mt-0.5">Completados</span>
        </div>

        <div
          onClick={() => setActiveTab('settlement')}
          className={`p-4 rounded-2xl border transition-all cursor-pointer shadow-2xs ${
            activeTab === 'settlement' ? 'bg-brand text-white border-brand' : 'bg-white border-slate-200/80 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between mb-1.5">
            <span className={`text-[10px] font-bold uppercase tracking-wider ${activeTab === 'settlement' ? 'text-white/80' : 'text-slate-500'}`}>
              Arqueo en Calle
            </span>
            <Wallet size={15} className={activeTab === 'settlement' ? 'text-white' : 'text-slate-500'} />
          </div>
          <div className={`text-xl sm:text-2xl font-extrabold font-mono tabular-nums ${activeTab === 'settlement' ? 'text-white' : 'text-slate-900'}`}>
            {formatPrice(driverSettlements.reduce((sum, d) => sum + d.totalUnsettledUSD, 0))}
          </div>
          <span className={`text-[10px] font-bold block mt-1 ${activeTab === 'settlement' ? 'text-white/80' : 'text-slate-400'}`}>
            Por recibir en caja
          </span>
        </div>
      </div>

      {/* Tabs Navigation - Unified White ERPSubMenuTabs Bar */}
      <ERPSubMenuTabs
        activeId={activeTab}
        onChange={(id) => {
          playClickSound();
          setActiveTab(id as any);
        }}
        tabs={[
          { id: 'pending', label: 'Por Despachar', icon: <Clock size={14} />, badge: pendingDeliveries.length || undefined },
          { id: 'in_transit', label: 'En Ruta / En Camino', icon: <Truck size={14} />, badge: inTransitDeliveries.length || undefined },
          { id: 'delivered', label: 'Entregados Hoy', icon: <CheckCircle2 size={14} />, badge: deliveredToday.length || undefined },
          { id: 'settlement', label: 'Arqueo & Billeteras Repartidores', icon: <Wallet size={14} />, badge: driverSettlements.filter(d => d.totalUnsettledUSD > 0).length || undefined }
        ]}
      />

      {/* TAB 1: POR DESPACHAR */}
      {activeTab === 'pending' && (
        <div className="space-y-4">
          {pendingDeliveries.length === 0 ? (
            <div className="bg-white rounded-[32px] p-12 text-center border border-slate-100 shadow-sm space-y-3">
              <CheckCircle2 size={44} className="text-emerald-500 mx-auto" />
              <h4 className="font-bold text-slate-800 text-base">¡Al día! No hay pedidos pendientes por despachar</h4>
              <p className="text-slate-400 text-xs max-w-sm mx-auto">
                Los nuevos pedidos para delivery que se reciban desde el POS o desde el menú de clientes se mostrarán aquí listos para asignar.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {pendingDeliveries.map(session => {
                const totalUSD = session.totalAmount || session.totalUSD || 0;
                const totalBs = totalUSD * activeRate;
                const orderNum = session.orderNumber || session.id.slice(-4).toUpperCase();
                const isPaid = session.paymentStatus === 'validated';
                const selectedDriver = selectedDriverMap[session.id] || session.assignedDriverId || '';

                return (
                  <div 
                    key={session.id}
                    className="bg-white rounded-3xl p-5 border border-amber-200 shadow-sm hover:shadow-md transition-all flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-3">
                      {/* Top Bar */}
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-black text-sm text-slate-900 bg-amber-50 px-2.5 py-1 rounded-xl border border-amber-200">
                          #{orderNum}
                        </span>
                        {isPaid ? (
                          <span className="text-[10px] font-black bg-emerald-50 text-emerald-800 px-2.5 py-1 rounded-full border border-emerald-200 flex items-center gap-1">
                            <CheckCircle2 size={12} className="text-emerald-600" /> Pagado Previamente
                          </span>
                        ) : (
                          <span className="text-[10px] font-black bg-amber-100 text-amber-900 px-2.5 py-1 rounded-full border border-amber-300 flex items-center gap-1">
                            <Clock size={12} /> Cobrar al Entregar
                          </span>
                        )}
                      </div>

                      {/* Customer and Address */}
                      <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-100 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-black text-slate-900 flex items-center gap-1.5">
                            <User size={13} className="text-slate-400" />
                            {session.customerName || 'Cliente'}
                          </span>
                          {session.customerPhone && (
                            <a 
                              href={`tel:${session.customerPhone}`}
                              className="font-mono font-bold text-indigo-600 hover:underline flex items-center gap-1"
                            >
                              <Phone size={11} /> {session.customerPhone}
                            </a>
                          )}
                        </div>

                        <div className="border-t border-slate-200/60 pt-2 text-xs space-y-1">
                          <p className="text-slate-700 font-medium leading-relaxed flex items-start gap-1.5">
                            <MapPin size={14} className="text-amber-600 shrink-0 mt-0.5" />
                            <span>{session.customerAddress || 'Dirección no especificada'}</span>
                          </p>
                          {session.deliveryReference && (
                            <p className="text-[11px] text-amber-900 font-bold bg-amber-50 p-1.5 rounded-lg">
                              Ref: {session.deliveryReference}
                            </p>
                          )}
                          {session.deliveryZoneName && (
                            <span className="text-[10px] text-slate-500 font-bold block">
                              Zona: {session.deliveryZoneName} (+{formatPrice(session.deliveryFee || 0)})
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Financial info */}
                      <div className="flex items-center justify-between pt-1">
                        <div>
                          <span className="text-[9.5px] uppercase font-bold text-slate-400 block tracking-wider">Monto del Pedido</span>
                          <span className="text-lg font-black text-slate-900 font-mono">{formatPrice(totalUSD)}</span>
                          <span className="text-xs text-slate-500 font-mono ml-1.5">({formatBs(toBolivares(totalUSD))})</span>
                        </div>
                        <div className="text-right">
                          <span className="text-[9.5px] uppercase font-bold text-slate-400 block tracking-wider">Método</span>
                          <span className="text-xs font-bold text-slate-700 capitalize">{session.paymentMethod || 'Efectivo / Pago Móvil'}</span>
                        </div>
                      </div>

                      {/* Driver Assignment Dropdown */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-[10px] font-black uppercase text-slate-400 block">
                            Asignar Repartidor:
                          </label>
                          {drivers.length === 0 && onViewChange && (
                            <button
                              type="button"
                              onClick={() => onViewChange('staff')}
                              className="text-[10px] font-bold text-indigo-600 hover:underline cursor-pointer"
                            >
                              + Registrar en Personal
                            </button>
                          )}
                        </div>
                        <select
                          value={selectedDriver || (drivers.length === 0 ? '__custom__' : '')}
                          onChange={(e) => {
                            setSelectedDriverMap({
                              ...selectedDriverMap,
                              [session.id]: e.target.value
                            });
                          }}
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-black cursor-pointer"
                        >
                          <option value="">-- Seleccionar Repartidor --</option>
                          {drivers.length > 0 && (
                            <optgroup label="Repartidores Oficiales">
                              {drivers.map(d => (
                                <option key={d.id} value={d.id}>
                                  🛵 {d.name} {d.phone ? `(${d.phone})` : ''}
                                </option>
                              ))}
                            </optgroup>
                          )}
                          {otherStaff.length > 0 && (
                            <optgroup label="Personal de Sala / Apoyo">
                              {otherStaff.map(s => (
                                <option key={s.id} value={s.id}>
                                  👤 {s.name} ({s.role || 'Staff'})
                                </option>
                              ))}
                            </optgroup>
                          )}
                          <option value="__custom__">🏍️ Repartidor Externo / Mototaxi (Manual)</option>
                        </select>

                        {(selectedDriver === '__custom__' || (!selectedDriver && drivers.length === 0)) && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                            <input
                              type="text"
                              placeholder="Nombre del motorizado *"
                              value={customDriverMap[session.id]?.name || ''}
                              onChange={(e) =>
                                setCustomDriverMap(prev => ({
                                  ...prev,
                                  [session.id]: {
                                    name: e.target.value,
                                    phone: prev[session.id]?.phone || ''
                                  }
                                }))
                              }
                              className="w-full bg-amber-50/60 border border-amber-200 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-amber-500"
                            />
                            <input
                              type="tel"
                              placeholder="WhatsApp (ej. 04141234567)"
                              value={customDriverMap[session.id]?.phone || ''}
                              onChange={(e) =>
                                setCustomDriverMap(prev => ({
                                  ...prev,
                                  [session.id]: {
                                    name: prev[session.id]?.name || '',
                                    phone: e.target.value
                                  }
                                }))
                              }
                              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-black"
                            />
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Action button */}
                    <button
                      onClick={() => handleAssignAndDispatch(session)}
                      disabled={isDispatchingId === session.id}
                      className="w-full py-3.5 bg-black hover:bg-slate-900 text-white rounded-2xl font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-md transition-all cursor-pointer disabled:opacity-50"
                    >
                      <Send size={15} className="text-amber-400" />
                      <span>{isDispatchingId === session.id ? 'Despachando...' : '⚡ Despachar & Notificar WhatsApp'}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: EN RUTA (IN_TRANSIT) */}
      {activeTab === 'in_transit' && (
        <div className="space-y-4">
          {inTransitDeliveries.length === 0 ? (
            <div className="bg-white rounded-[32px] p-12 text-center border border-slate-100 shadow-sm space-y-3">
              <Truck size={44} className="text-slate-300 mx-auto" />
              <h4 className="font-bold text-slate-800 text-base">No hay repartidores en ruta en este momento</h4>
              <p className="text-slate-400 text-xs max-w-sm mx-auto">
                Los pedidos despachados aparecerán aquí para monitorear el tiempo de entrega y el contacto en vivo con el repartidor.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {inTransitDeliveries.map(session => {
                const totalUSD = session.totalAmount || session.totalUSD || 0;
                const orderNum = session.orderNumber || session.id.slice(-4).toUpperCase();
                const dispatchedTime = session.deliveryDispatchedAt ? new Date(session.deliveryDispatchedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';

                return (
                  <div key={session.id} className="bg-white rounded-3xl p-5 border border-indigo-200 shadow-sm flex flex-col justify-between gap-4">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-black text-sm text-slate-900 bg-indigo-50 px-2.5 py-1 rounded-xl border border-indigo-200">
                          #{orderNum}
                        </span>
                        <span className="text-[10px] font-black bg-indigo-100 text-indigo-900 px-3 py-1 rounded-full border border-indigo-300 flex items-center gap-1.5 animate-pulse">
                          <Truck size={12} /> En Camino ({dispatchedTime})
                        </span>
                      </div>

                      {/* Repartidor Info Badge */}
                      <div className="bg-indigo-50/70 p-3 rounded-2xl border border-indigo-100 flex items-center justify-between">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-full bg-indigo-600 text-white font-black text-xs flex items-center justify-center">
                            🛵
                          </div>
                          <div>
                            <span className="text-[9.5px] uppercase font-bold text-indigo-500 block">Repartidor Asignado</span>
                            <span className="font-bold text-xs text-indigo-950">{session.assignedDriverName || 'Repartidor'}</span>
                          </div>
                        </div>
                        {session.assignedDriverPhone && (
                          <a
                            href={`https://wa.me/${session.assignedDriverPhone.replace(/[^0-9]/g, '')}`}
                            target="_blank"
                            rel="noreferrer"
                            className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs flex items-center gap-1 shadow-xs"
                          >
                            <MessageCircle size={13} />
                            <span>WhatsApp</span>
                          </a>
                        )}
                      </div>

                      {/* Customer info */}
                      <div className="text-xs space-y-1">
                        <div className="flex justify-between font-bold text-slate-800">
                          <span>Cliente: {session.customerName}</span>
                          <span>{session.customerPhone}</span>
                        </div>
                        <p className="text-slate-600">{session.customerAddress}</p>
                      </div>

                      <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
                        <span className="text-slate-400 font-bold uppercase text-[10px]">Monto a cobrar en calle:</span>
                        <span className="font-black text-slate-900 font-mono text-base">
                          {session.paymentStatus === 'validated' ? 'PAGADO (No cobrar)' : formatPrice(totalUSD)}
                        </span>
                      </div>
                    </div>

                    {/* Quick Manual Complete if driver cannot access app */}
                    <button
                      onClick={async () => {
                        if (confirm(`¿Marcar pedido #${orderNum} como entregado manualmente?`)) {
                          await updateDoc(doc(db, 'sessions', session.id), {
                            deliveryStatus: 'delivered',
                            deliveryDeliveredAt: new Date().toISOString(),
                            status: 'completed'
                          });
                          playSuccessSound();
                        }
                      }}
                      className="w-full py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs flex items-center justify-center gap-2 cursor-pointer transition-colors"
                    >
                      <CheckCircle2 size={14} className="text-emerald-600" />
                      <span>Confirmar Entrega Manualmente en Caja</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: ENTREGADOS HOY */}
      {activeTab === 'delivered' && (
        <div className="bg-white rounded-[32px] border border-slate-100 shadow-sm overflow-hidden p-6">
          <h3 className="font-bold text-slate-900 text-base mb-4 flex items-center justify-between">
            <span>Historial de Entregas del Turno</span>
            <span className="text-xs font-bold text-slate-400">{deliveredToday.length} pedidos completados</span>
          </h3>

          {deliveredToday.length === 0 ? (
            <div className="py-12 text-center text-slate-400 italic text-sm">
              Aún no se han completado entregas en este turno.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-100 text-slate-400 uppercase text-[10px] font-bold">
                    <th className="pb-3 pr-4">Orden</th>
                    <th className="pb-3 pr-4">Cliente / Dirección</th>
                    <th className="pb-3 pr-4">Repartidor</th>
                    <th className="pb-3 pr-4">Monto Cobrado</th>
                    <th className="pb-3 pr-4">Hora Entrega</th>
                    <th className="pb-3 text-right">Liquidación</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50">
                  {deliveredToday.map(s => {
                    const deliveredTime = s.deliveryDeliveredAt ? new Date(s.deliveryDeliveredAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Completado';
                    const amountUSD = s.driverCollectedAmount || s.totalAmount || 0;
                    const isSettled = s.driverSettledWithCashier;

                    return (
                      <tr key={s.id} className="hover:bg-slate-50/50 transition-colors">
                        <td className="py-3 pr-4 font-mono font-bold text-slate-900">
                          #{s.orderNumber || s.id.slice(-4).toUpperCase()}
                        </td>
                        <td className="py-3 pr-4">
                          <div className="font-bold text-slate-800">{s.customerName || 'Cliente'}</div>
                          <div className="text-[10px] text-slate-400 truncate max-w-[200px]">{s.customerAddress}</div>
                        </td>
                        <td className="py-3 pr-4 font-bold text-indigo-900">
                          {s.assignedDriverName || 'Repartidor'}
                        </td>
                        <td className="py-3 pr-4 font-mono font-bold text-slate-900">
                          {formatPrice(amountUSD)}
                        </td>
                        <td className="py-3 pr-4 text-slate-500">
                          {deliveredTime}
                        </td>
                        <td className="py-3 text-right">
                          {isSettled ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
                              <Check size={10} /> Liquidado en Caja
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 bg-amber-50 px-2.5 py-0.5 rounded-full border border-amber-200">
                              En Bolsillo Repartidor
                            </span>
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

      {/* TAB 4: ARQUEO & BILLETERA DE REPARTIDORES */}
      {activeTab === 'settlement' && (
        <div className="space-y-6">
          <div className="bg-gradient-to-r from-slate-900 via-slate-850 to-slate-900 text-white rounded-[32px] p-6 shadow-md">
            <h3 className="font-black text-lg text-white mb-1 flex items-center gap-2">
              <Wallet className="text-amber-400" size={20} />
              <span>Arqueo y Liquidación de Efectivo de la Flota</span>
            </h3>
            <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
              Consolida el dinero en efectivo que tus repartidores cobraron en calle durante las entregas. 
              Al hacer clic en "Recibir y Liquidar", el dinero ingresa formalmente al arqueo de caja con registro forense de auditoría.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {driverSettlements.length === 0 ? (
              <div className="col-span-full bg-white rounded-[32px] p-12 text-center border border-slate-100 shadow-sm text-slate-400 italic text-sm">
                No hay registros de entregas para liquidar en este turno.
              </div>
            ) : (
              driverSettlements.map(item => (
                <div key={item.driverId} className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs flex flex-col justify-between gap-5">
                  <div className="space-y-4">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                      <div>
                        <span className="text-[10px] uppercase font-black text-slate-400 block tracking-wider">Repartidor</span>
                        <h4 className="font-black text-base text-slate-900">{item.driverName}</h4>
                      </div>
                      <div className="w-10 h-10 rounded-2xl bg-amber-50 text-amber-700 flex items-center justify-center font-bold">
                        🛵
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100">
                        <span className="text-[10px] text-slate-400 uppercase font-bold block">Entregas</span>
                        <span className="font-black text-lg text-slate-900">{item.sessions.length} pedidos</span>
                      </div>
                      <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100">
                        <span className="text-[10px] text-slate-400 uppercase font-bold block">Total Cobrado</span>
                        <span className="font-black text-lg text-slate-900 font-mono">{formatPrice(item.totalCashUSD)}</span>
                      </div>
                    </div>

                    <div className="p-4 bg-amber-50/70 border border-amber-200/80 rounded-2xl">
                      <span className="text-[10px] uppercase font-black text-amber-900 tracking-wider block">Efectivo Pendiente por Liquidar:</span>
                      <div className="text-2xl font-black text-amber-950 font-mono mt-0.5">
                        {formatPrice(item.totalUnsettledUSD)}
                      </div>
                      <span className="text-[11px] font-mono text-amber-800 font-bold block">
                        {formatBs(toBolivares(item.totalUnsettledUSD))}
                      </span>
                    </div>
                  </div>

                  <button
                    onClick={() => handleSettleDriverWallet(item)}
                    disabled={item.totalUnsettledUSD <= 0 || isSettlingDriverId === item.driverId}
                    className={`w-full py-3.5 rounded-2xl font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-all cursor-pointer shadow-md ${
                      item.totalUnsettledUSD > 0
                        ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-600/20'
                        : 'bg-slate-100 text-slate-400 cursor-not-allowed shadow-none'
                    }`}
                  >
                    <DollarSign size={16} />
                    <span>
                      {item.totalUnsettledUSD > 0 ? 'Recibir y Liquidar Efectivo' : '✓ Al día con Caja'}
                    </span>
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
