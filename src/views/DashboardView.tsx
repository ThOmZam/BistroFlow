import React, { useState, useEffect, useMemo } from 'react';
import { collection, onSnapshot, query, where, getDocs, doc, updateDoc, collectionGroup } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useRestaurantData } from '../hooks/useRestaurantData';
import { useCurrency } from '../context/CurrencyContext';
import { 
  DollarSign, 
  Users, 
  Flame, 
  AlertCircle, 
  CheckCircle2, 
  TrendingUp, 
  Smartphone, 
  Clock, 
  ShoppingBag, 
  Receipt,
  X,
  Bell,
  ArrowRight,
  Sparkles,
  Info,
  ChefHat,
  Coins,
  LayoutDashboard
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import ERPPageHeader from '../components/ERPPageHeader';
import { formatTableLabel } from '../lib/tableUtils';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  rectSortingStrategy,
  useSortable
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

function SortableItem({ id, isEditingLayout, children, className }: any) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging
  } = useSortable({ id, disabled: !isEditingLayout });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 100 : 'auto',
    opacity: isDragging ? 0.8 : 1,
  };

  return (
    <div ref={setNodeRef} style={style} className={className} {...(isEditingLayout ? attributes : {})} {...(isEditingLayout ? listeners : {})}>
      {children}
    </div>
  );
}

export default function DashboardView({ currentUser, onViewChange }: { currentUser: any; onViewChange: (view: string) => void }) {
  const { tables, settings } = useRestaurantData();
  const { activeCurrency, currencySymbol, currentRateBs, formatPrice, toBolivares, formatBs } = useCurrency();
  const exchangeRate = currentRateBs || settings?.exchangeRate || 874.73;
  const [sessions, setSessions] = useState<any[]>([]);
  const [kitchenOrders, setKitchenOrders] = useState<any[]>([]);
  const [chatsCount, setChatsCount] = useState(0);

  const defaultLayout = [
    'revenue', 'tables', 'validations', 'deliveries', 
    'salon_sales', 'delivery_sales', 'pickup_sales', 'service_time',
    'alerts', 'salon', 'caja', 'cocina', 'chat'
  ];
  const [dashboardLayout, setDashboardLayout] = useState(() => {
    const saved = localStorage.getItem('bistro_dashboard_layout_v2');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      } catch (e) {}
    }
    return defaultLayout;
  });

  useEffect(() => {
    localStorage.setItem('bistro_dashboard_layout_v2', JSON.stringify(dashboardLayout));
  }, [dashboardLayout]);

  const [isEditingLayout, setIsEditingLayout] = useState(false);
  const [showWidgetSettings, setShowWidgetSettings] = useState(false);

  const WIDGET_CONFIGS: Record<string, { label: string; span: string }> = {
    revenue: { label: 'Venta Acumulada', span: 'col-span-1 md:col-span-6 lg:col-span-3' },
    tables: { label: 'Mesas Ocupadas', span: 'col-span-1 md:col-span-6 lg:col-span-3' },
    validations: { label: 'Caja por Validar', span: 'col-span-1 md:col-span-6 lg:col-span-3' },
    deliveries: { label: 'Envíos en Curso', span: 'col-span-1 md:col-span-6 lg:col-span-3' },
    salon_sales: { label: 'Ventas Salón', span: 'col-span-1 md:col-span-6 lg:col-span-3' },
    delivery_sales: { label: 'Ventas Delivery', span: 'col-span-1 md:col-span-6 lg:col-span-3' },
    pickup_sales: { label: 'Ventas Pickup', span: 'col-span-1 md:col-span-6 lg:col-span-3' },
    service_time: { label: 'Prom. Ciclo Servicio', span: 'col-span-1 md:col-span-6 lg:col-span-3' },
    alerts: { label: 'Alertas', span: 'col-span-2 md:col-span-12 lg:col-span-8' },
    salon: { label: 'Estado Salón', span: 'col-span-2 md:col-span-12 lg:col-span-4' },
    caja: { label: 'Estado Caja', span: 'col-span-2 md:col-span-12 lg:col-span-4' },
    cocina: { label: 'Estado Cocina', span: 'col-span-2 md:col-span-12 lg:col-span-4' },
    chat: { label: 'Chat Interno', span: 'col-span-2 md:col-span-12 lg:col-span-4' }
  };


  const [isLoading, setIsLoading] = useState(true);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 5,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  function handleDragEnd(event: any) {
    const { active, over } = event;
    if (active && over && active.id !== over.id) {
      setDashboardLayout((items) => {
        const oldIndex = items.indexOf(active.id);
        const newIndex = items.indexOf(over.id);
        return arrayMove(items, oldIndex, newIndex);
      });
    }
  }

  const toggleWidget = (widgetId: string) => {
    setDashboardLayout(prev => {
      if (prev.includes(widgetId)) {
        return prev.filter(id => id !== widgetId);
      } else {
        return [...prev, widgetId];
      }
    });
  };


  // Load live active sessions & kitchen orders
  useEffect(() => {
    const unsubSessions = onSnapshot(collection(db, 'sessions'), (snap) => {
      setSessions(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      setIsLoading(false);
    });

    const unsubChats = onSnapshot(collection(db, 'chats'), (snap) => {
      setChatsCount(snap.size);
    });

    // Listen to active kitchen orders (pending, preparing, ready, enviado)
    const qKitchen = query(
      collectionGroup(db, 'orders'),
      where('status', 'in', ['pending', 'preparing', 'ready', 'enviado'])
    );
    const unsubKitchen = onSnapshot(qKitchen, (snap) => {
      setKitchenOrders(
        snap.docs.map(d => ({
          id: d.id,
          sessionId: d.ref.path.match(/sessions\/([^\/]+)/)?.[1] || null,
          ...d.data()
        }))
      );
    }, (err) => {
      console.error('Error listening to kitchen orders in Dashboard:', err);
    });

    return () => {
      unsubSessions();
      unsubChats();
      unsubKitchen();
    };
  }, []);

  // Compute live states
  const activeSessions = useMemo(() => sessions.filter(s => s.status === 'active'), [sessions]);
  const completedSessions = useMemo(
    () =>
      sessions.filter(
        s =>
          s.status !== 'cancelled' &&
          s.paymentStatus !== 'voided' &&
          (s.status === 'completed' || s.paymentStatus === 'validated')
      ),
    [sessions]
  );

  // Analytics Metrics
  const {
    deliverySalesUSD,
    pickupSalesUSD,
    dineInSalesUSD,
    deliveryCount,
    pickupCount,
    dineInCount,
    avgServiceTimeMinutes
  } = useMemo(() => {
    let deliverySalesUSD = 0;
    let pickupSalesUSD = 0;
    let dineInSalesUSD = 0;
    let deliveryCount = 0;
    let pickupCount = 0;
    let dineInCount = 0;

    let totalServiceTime = 0;
    let serviceTimeCount = 0;

    completedSessions.forEach(s => {
      const isCredit = s.payment?.method === 'credito' || s.paymentMethod === 'credito';
      const amount = isCredit ? 0 : (s.totalAmount || 0);

      const isDeliveryType = s.type === 'delivery' || (s.tableId && String(s.tableId).startsWith('delivery'));
      const isPickup = s.deliveryType === 'pickup';

      if (isDeliveryType && !isPickup) {
        deliverySalesUSD += amount;
        deliveryCount++;
      } else if (isDeliveryType && isPickup) {
        pickupSalesUSD += amount;
        pickupCount++;
      } else {
        dineInSalesUSD += amount;
        dineInCount++;
      }

      const start = s.startTime ? new Date(s.startTime).getTime() : null;
      const end = s.payment?.timestamp ? new Date(s.payment.timestamp).getTime() : null;
      if (start && end && end > start) {
        totalServiceTime += (end - start);
        serviceTimeCount++;
      }
    });

    return {
      deliverySalesUSD,
      pickupSalesUSD,
      dineInSalesUSD,
      deliveryCount,
      pickupCount,
      dineInCount,
      avgServiceTimeMinutes: serviceTimeCount > 0 ? Math.round((totalServiceTime / serviceTimeCount) / 1000 / 60) : 0
    };
  }, [completedSessions]);

  // Earnings calculation
  const salesUSD = useMemo(() => {
    return completedSessions.reduce((sum, s) => {
      const isCredit = s.payment?.method === 'credito' || s.paymentMethod === 'credito';
      if (isCredit) return sum;
      return sum + (s.totalAmount || 0);
    }, 0);
  }, [completedSessions]);
  const salesBs = salesUSD * exchangeRate;

  // Active Tables States
  const occupiedTables = tables.filter(t => t.status === 'occupied').length;
  const waitingBillTables = tables.filter(t => t.status === 'waiting_bill').length;
  const freeTables = tables.length - occupiedTables - waitingBillTables;

  // Cashier Validation Alerts
  const pendingValidations = useMemo(() => {
    return activeSessions.filter(s => s.paymentStatus === 'pending_validation' || s.paymentStatus === 'pending_credit_approval');
  }, [activeSessions]);

  // Delivery Active Orders
  const activeDeliveries = useMemo(() => {
    return activeSessions.filter(s => s.type === 'delivery' || s.tableId?.startsWith('delivery-'));
  }, [activeSessions]);

  // Alerts List builder
  const alerts = useMemo(() => {
    const list: { id: string; type: 'warning' | 'info' | 'success' | 'alert'; message: string; time: string; link: string }[] = [];

    // Table waiting bill
    tables.forEach(t => {
      if (t.status === 'waiting_bill') {
        list.push({
          id: `table-bill-${t.id}`,
          type: 'warning',
          message: `${formatTableLabel(t.number)} solicita la cuenta total.`,
          time: 'Hace un momento',
          link: 'waiter'
        });
      }
    });

    // Pending payment validation (synced with Caja -> Validación de Pagos)
    pendingValidations.forEach(pv => {
      const isCredit = pv.paymentStatus === 'pending_credit_approval';
      list.push({
        id: `pay-val-${pv.id}`,
        type: 'alert',
        message: `${pv.customerName || 'Cliente'}: Pago de ${formatPrice(pv.totalAmount || 0)} por ${isCredit ? 'Crédito' : pv.paymentMethod || 'Pago Móvil'} en espera de validación.`,
        time: 'Requiere Caja',
        link: 'caja'
      });
    });

    // Active deliveries that are por_cobrar / contra-entrega (NOT pending payment validation)
    activeDeliveries.forEach(ad => {
      if (
        ad.paymentStatus === 'validated' ||
        ad.paymentStatus === 'pending_validation' ||
        ad.paymentStatus === 'pending_credit_approval'
      ) {
        return;
      }
      const orderNum = ad.orderNumber || ad.id.substring(0, 4);
      const totalLabel = formatPrice(Number(ad.totalAmount || 0));
      list.push({
        id: `deliv-pay-${ad.id}`,
        type: 'info',
        message: `Pedido Delivery #${orderNum} (${ad.customerName || 'Cliente'}): En curso — Por cobrar al entregar (${totalLabel}).`,
        time: 'Por Cobrar',
        link: 'caja'
      });
    });

    return list;
  }, [tables, pendingValidations, activeDeliveries, formatPrice]);

  // Group kitchen orders by batch/timestamp for KDS preview
  const groupedTickets = useMemo(() => {
    const groups: Record<string, any> = {};

    kitchenOrders.forEach((order: any) => {
      const key = order.batchId || order.timestamp; // Group key
      if (!groups[key]) {
        groups[key] = {
          id: key,
          tableName: order.tableName || 'Desconocido',
          timestamp: order.timestamp,
          isDelivery: order.isDelivery,
          customerName: order.customerName,
          items: []
        };
      }
      groups[key].items.push(order);
    });

    // Sort by oldest first
    return Object.values(groups).sort((a: any, b: any) => 
      new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
    );
  }, [kitchenOrders]);

  // Cash desk total today (Validated Sessions Total)
  const totalReconciled = useMemo(() => {
    return completedSessions.reduce((acc, s) => {
      const isCredit = s.payment?.method === 'credito' || s.paymentMethod === 'credito';
      if (isCredit) return acc;
      return acc + (s.totalAmount || s.pendingPayment?.totalUSD || 0);
    }, 0);
  }, [completedSessions]);

  if (isLoading) {
    return (
      <div className="flex justify-center items-center py-40">
        <div className="w-10 h-10 border-4 border-black border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  // 1. Waiter (Mesero) Dashboard

  const dashboardMetrics = {
    totalSales: salesUSD || 0,
    activeTables: occupiedTables || 0,
    validationsPending: pendingValidations.length || 0,
    activeDeliveries: activeDeliveries.length || 0,
    salonCount: dineInCount || 0,
    pickupCount: pickupCount || 0,
    deliveryCount: deliveryCount || 0,
  };

  const salesByChannel = {
    salon: dineInSalesUSD || 0,
    pickup: pickupSalesUSD || 0,
    delivery: deliverySalesUSD || 0,
  };

  const avgServiceTime = avgServiceTimeMinutes || 0;
  
  // mockAlerts maps from the 'alerts' array which has { id, type, message, time, link }
  const mockAlerts = (alerts || []).map(a => ({
    id: a.id,
    type: a.type === 'alert' ? 'critical' : a.type,
    title: a.message,
    desc: 'Atención requerida',
    time: a.time
  }));

  if (currentUser.role === 'waiter') {
    return (
      <div className="w-full flex-1 flex flex-col pb-16 min-h-full">
        {/* Header */}
        <header className="mb-8">
          <div className="flex items-center gap-2 mb-2">
            <span className="bg-indigo-600 text-white text-[10px] font-black tracking-widest px-2.5 py-1 rounded-full uppercase">
              Servicio / Mesero
            </span>
            <div className="h-2 w-2 bg-emerald-500 rounded-full animate-pulse" />
            <span className="text-xs text-slate-400 font-mono">Conectado</span>
          </div>
          <h2 className="text-3xl font-black tracking-tight text-slate-900 flex items-center gap-2">
            ¡Hola, {currentUser.name}! 👋
          </h2>
          <p className="text-slate-500 text-sm mt-1">
            Gestiona tus mesas, atiende comandas y mantén informada a la cocina.
          </p>
        </header>

        {/* Waiter KPI Row */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
          <div className="bg-white p-6 rounded-[28px] border border-slate-100 shadow-sm flex items-center gap-4">
            <div className="w-12 h-12 bg-indigo-50 text-indigo-600 rounded-2xl flex items-center justify-center shrink-0">
              <Users size={24} />
            </div>
            <div>
              <span className="text-[10px] uppercase font-black text-slate-400 block">Mesas Ocupadas</span>
              <div className="text-2xl font-black text-slate-900">{occupiedTables} / {tables.length}</div>
            </div>
          </div>

          <div className={`p-6 rounded-[28px] border transition-colors flex items-center gap-4 ${
            waitingBillTables > 0 ? 'bg-amber-50/50 border-amber-200 text-amber-900' : 'bg-white border-slate-100 shadow-sm'
          }`}>
            <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${
              waitingBillTables > 0 ? 'bg-amber-100 text-amber-700 animate-pulse' : 'bg-slate-50 text-slate-400'
            }`}>
              <Receipt size={24} />
            </div>
            <div>
              <span className="text-[10px] uppercase font-black text-slate-400 block">Pidiendo Cuenta</span>
              <div className="text-2xl font-black">{waitingBillTables} mesas</div>
            </div>
          </div>

          <div className="bg-white p-6 rounded-[28px] border border-slate-100 shadow-sm flex items-center gap-4">
            <div className="w-12 h-12 bg-emerald-50 text-emerald-600 rounded-2xl flex items-center justify-center shrink-0">
              <Clock size={24} />
            </div>
            <div>
              <span className="text-[10px] uppercase font-black text-slate-400 block">Mesas Libres</span>
              <div className="text-2xl font-black text-slate-900">{freeTables}</div>
            </div>
          </div>
        </div>

        {/* Main Content Layout for Waiter */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Floor Status */}
          <div className="lg:col-span-2 bg-white p-6 rounded-[32px] border border-slate-100 shadow-sm">
            <div className="flex justify-between items-center mb-6">
              <h3 className="font-black text-base text-slate-900">Mapa Rápido de Salón</h3>
              <button 
                onClick={() => onViewChange('waiter')}
                className="text-xs font-bold text-indigo-600 hover:underline"
              >
                Ver Salón
              </button>
            </div>
            
            <div className="grid grid-cols-3 md:grid-cols-4 gap-4">
              {tables.map(table => {
                const isOccupied = table.status === 'occupied';
                const isWaitingBill = table.status === 'waiting_bill';
                return (
                  <div 
                    key={table.id}
                    onClick={() => onViewChange('waiter')}
                    className={`aspect-square rounded-2xl flex flex-col items-center justify-center cursor-pointer transition-all hover:scale-105 border ${
                      isWaitingBill 
                        ? 'bg-amber-100 border-amber-300 text-amber-800 font-bold animate-pulse shadow-sm' 
                        : isOccupied 
                        ? 'bg-indigo-50 border-indigo-100 text-indigo-800 font-semibold' 
                        : 'bg-slate-50 border-slate-100 text-slate-400'
                    }`}
                  >
                    <span className="text-xs font-black">M-{table.number}</span>
                    <span className="text-[8px] font-bold mt-1 opacity-75">
                      {isWaitingBill ? 'Pide Cuenta' : isOccupied ? 'Ocupada' : 'Libre'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Service Actions & Alerts */}
          <div className="space-y-6">
            <div className="bg-slate-900 text-white p-6 rounded-[32px] flex flex-col justify-between">
              <div>
                <span className="text-[10px] uppercase tracking-widest text-slate-400 font-extrabold block mb-2">Comandos Rápidos</span>
                <h4 className="text-base font-black mb-2">Atención de Clientes</h4>
                <p className="text-slate-300 text-xs leading-relaxed">
                  Abre el panel de salón para tomar pedidos, modificar comensales, imprimir comandas o solicitar la cuenta a la caja.
                </p>
              </div>
              <button 
                onClick={() => onViewChange('waiter')}
                className="w-full bg-white hover:bg-slate-100 text-black p-3.5 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-2 mt-6"
              >
                Abrir Salón y Mesas <ArrowRight size={14} />
              </button>
            </div>

            {/* Notifications specifically for waiters */}
            <div className="bg-slate-50 p-6 rounded-[32px] border border-slate-100">
              <h4 className="font-extrabold text-sm text-slate-900 mb-3 flex items-center gap-1.5">
                <Bell size={16} className="text-indigo-600" />
                Alertas de Salón
              </h4>
              <div className="space-y-3">
                {tables.filter(t => t.status === 'waiting_bill').map(t => (
                  <div key={t.id} className="bg-white p-3 rounded-xl border border-amber-100 flex justify-between items-center text-xs">
                    <div>
                      <span className="font-black text-amber-800">{formatTableLabel(t.number)}</span>
                      <p className="text-[10px] text-slate-500 mt-0.5">Pidiendo la cuenta total.</p>
                    </div>
                    <button 
                      onClick={() => onViewChange('waiter')}
                      className="bg-amber-100 text-amber-800 font-bold px-2 py-1 rounded-lg text-[9px] uppercase tracking-wider"
                    >
                      Ir
                    </button>
                  </div>
                ))}
                {tables.filter(t => t.status === 'waiting_bill').length === 0 && (
                  <p className="text-xs text-slate-400 text-center py-4">No hay solicitudes de cuentas activas.</p>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 2. Kitchen / Cook (Cocina) Dashboard
  if (currentUser.role === 'cook') {
    return (
      <div className="w-full flex-1 flex flex-col pb-16 min-h-full">
        {/* Header */}
        <header className="mb-8">
          <div className="flex items-center gap-2 mb-2">
            <span className="bg-amber-600 text-white text-[10px] font-black tracking-widest px-2.5 py-1 rounded-full uppercase flex items-center gap-1">
              <Flame size={10} /> Cocina / KDS
            </span>
            <div className="h-2 w-2 bg-emerald-500 rounded-full animate-pulse" />
            <span className="text-xs text-slate-400 font-mono">Fuegos Activos</span>
          </div>
          <h2 className="text-3xl font-black tracking-tight text-slate-900 flex items-center gap-2">
            ¡Hola, Chef {currentUser.name}! 🍳
          </h2>
          <p className="text-slate-500 text-sm mt-1">
            Revisa las comandas pendientes de preparación y mantén el ritmo de salida del menú.
          </p>
        </header>

        {/* Cook KPI Row */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
          <div className="bg-white p-6 rounded-[28px] border border-slate-100 shadow-sm flex items-center gap-4">
            <div className="w-12 h-12 bg-amber-50 text-amber-600 rounded-2xl flex items-center justify-center shrink-0">
              <ChefHat size={24} />
            </div>
            <div>
              <span className="text-[10px] uppercase font-black text-slate-400 block">Comandas Pendientes</span>
              <div className="text-2xl font-black text-slate-900">{groupedTickets.length} comandas</div>
            </div>
          </div>

          <div className="bg-white p-6 rounded-[28px] border border-slate-100 shadow-sm flex items-center gap-4">
            <div className="w-12 h-12 bg-rose-50 text-rose-600 rounded-2xl flex items-center justify-center shrink-0">
              <Flame size={24} />
            </div>
            <div>
              <span className="text-[10px] uppercase font-black text-slate-400 block">Platos por Preparar</span>
              <div className="text-2xl font-black text-slate-900">{kitchenOrders.length} platos</div>
            </div>
          </div>
        </div>

        {/* Main Content Layout for Kitchen */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Active Tickets Queue Preview */}
          <div className="lg:col-span-2 bg-white p-6 rounded-[32px] border border-slate-100 shadow-sm">
            <div className="flex justify-between items-center mb-6">
              <h3 className="font-black text-base text-slate-900 flex items-center gap-2">
                <ChefHat size={18} /> Cola de Comandas (Viejo a Nuevo)
              </h3>
              <button 
                onClick={() => onViewChange('kitchen')}
                className="text-xs font-bold text-amber-600 hover:underline"
              >
                Pantalla KDS Completa
              </button>
            </div>

            <div className="space-y-4">
              {groupedTickets.slice(0, 3).map((ticket: any) => (
                <div key={ticket.id} className="p-4 bg-slate-50 rounded-2xl border border-slate-100">
                  <div className="flex justify-between items-center border-b border-slate-200 pb-2 mb-2">
                    <span className="font-black text-sm text-slate-800">{ticket.tableName}</span>
                    <span className="text-[10px] text-slate-400 font-mono">
                      {new Date(ticket.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {ticket.items.map((item: any, idx: number) => (
                      <div key={idx} className="text-xs font-semibold text-slate-700 flex justify-between">
                        <span>{item.quantity}x {item.itemName}</span>
                        {item.note && <span className="text-amber-600 italic">"{item.note}"</span>}
                      </div>
                    ))}
                  </div>
                </div>
              ))}

              {groupedTickets.length === 0 && (
                <div className="text-center py-12 text-slate-400 border border-dashed border-slate-200 rounded-2xl">
                  <CheckCircle2 size={32} className="mx-auto text-emerald-500 mb-2" />
                  <span className="font-bold text-xs text-slate-700">¡Fuegos despejados!</span>
                  <p className="text-[10px] mt-0.5 text-slate-400">No hay pedidos pendientes en la cola de cocina.</p>
                </div>
              )}

              {groupedTickets.length > 3 && (
                <button 
                  onClick={() => onViewChange('kitchen')}
                  className="w-full text-center text-xs font-bold text-indigo-500 hover:underline pt-2"
                >
                  Y {groupedTickets.length - 3} comanda(s) más. Ver todo...
                </button>
              )}
            </div>
          </div>

          {/* Kitchen Action Card & Reminders */}
          <div className="space-y-6">
            <div className="bg-gradient-to-br from-amber-600 to-rose-600 text-white p-6 rounded-[32px] shadow-lg shadow-amber-500/10 flex flex-col justify-between">
              <div>
                <span className="text-[10px] uppercase tracking-widest text-amber-200 font-extrabold block mb-2">Control de Despacho</span>
                <h4 className="text-base font-black mb-2">Pantalla de Cocina (KDS)</h4>
                <p className="text-white/90 text-xs leading-relaxed">
                  Marca las comandas listas para que los meseros retiren los platos de inmediato. Deduce ingredientes automáticamente.
                </p>
              </div>
              <button 
                onClick={() => onViewChange('kitchen')}
                className="w-full bg-white hover:bg-slate-100 text-slate-900 p-3.5 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-2 mt-6 shadow-md"
              >
                Abrir Pantalla KDS <ArrowRight size={14} />
              </button>
            </div>

            <div className="bg-slate-50 p-6 rounded-[32px] border border-slate-100">
              <h4 className="font-extrabold text-xs text-slate-400 uppercase tracking-wider mb-2">Consejos del Día</h4>
              <p className="text-xs text-slate-600 leading-relaxed font-medium">
                "La cocina excelente se define por la consistencia, el calor de los platos al salir y el trabajo en equipo con la sala."
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 3. Caja (Caja y Facturación) Dashboard
  if (currentUser.role === 'finance') {
    return (
      <div className="w-full flex-1 flex flex-col pb-16 min-h-full">
        {/* Header */}
        <header className="mb-8 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <span className="bg-emerald-600 text-white text-[10px] font-black tracking-widest px-2.5 py-1 rounded-full uppercase">
                Caja y Facturación
              </span>
              <div className="h-2 w-2 bg-emerald-500 rounded-full animate-pulse" />
              <span className="text-xs text-slate-400 font-mono">Caja Abierta</span>
            </div>
            <h2 className="text-3xl font-black tracking-tight text-slate-900 flex items-center gap-2">
              ¡Hola, {currentUser.name}! 🪙
            </h2>
            <p className="text-slate-500 text-sm mt-1">
              Supervisa las validaciones de pagos, gestiona créditos de clientes y mantén el saldo al día.
            </p>
          </div>

          {/* Quick Official Exchange Rate Adjuster (ReadOnly for Cashier) */}
          <div className="bg-white p-3.5 rounded-2xl border border-slate-100 shadow-sm text-xs flex items-center gap-3">
            <span className="text-slate-500 font-medium">Oficial: <strong className="text-slate-800">1 {currencySymbol} = {exchangeRate} Bs.</strong></span>
          </div>
        </header>

        {/* Caja KPI Row */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
          <div className="bg-white p-6 rounded-[28px] border border-slate-100 shadow-sm flex items-center gap-4">
            <div className="w-12 h-12 bg-emerald-50 text-emerald-600 rounded-2xl flex items-center justify-center shrink-0">
              <DollarSign size={24} />
            </div>
            <div>
              <span className="text-[10px] uppercase font-black text-slate-400 block">Total en Caja (Efectivo/Val.)</span>
              <div className="text-2xl font-black text-slate-900">{formatPrice(totalReconciled)}</div>
              <span className="text-[10px] font-mono text-slate-400">{formatBs(toBolivares(totalReconciled))}</span>
            </div>
          </div>

          <div className={`p-6 rounded-[28px] border transition-colors flex items-center gap-4 ${
            pendingValidations.length > 0 ? 'bg-rose-50/40 border-rose-200 text-rose-900' : 'bg-white border-slate-100 shadow-sm'
          }`}>
            <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${
              pendingValidations.length > 0 ? 'bg-rose-100 text-rose-700 animate-pulse' : 'bg-slate-50 text-slate-400'
            }`}>
              <Receipt size={24} />
            </div>
            <div>
              <span className="text-[10px] uppercase font-black text-slate-400 block">Por Validar</span>
              <div className="text-2xl font-black">{pendingValidations.length} pagos</div>
            </div>
          </div>

          <div className="bg-white p-6 rounded-[28px] border border-slate-100 shadow-sm flex items-center gap-4">
            <div className="w-12 h-12 bg-indigo-50 text-indigo-600 rounded-2xl flex items-center justify-center shrink-0">
              <ShoppingBag size={24} />
            </div>
            <div>
              <span className="text-[10px] uppercase font-black text-slate-400 block">Deliveries Activos</span>
              <div className="text-2xl font-black text-slate-900">{activeDeliveries.length} pedidos</div>
            </div>
          </div>
        </div>

        {/* Main Content Layout for Caja */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Actionable Validations List */}
          <div className="lg:col-span-2 bg-white p-6 rounded-[32px] border border-slate-100 shadow-sm">
            <div className="flex justify-between items-center mb-6">
              <h3 className="font-black text-base text-slate-900 flex items-center gap-2">
                <Receipt size={18} className="text-black" /> Validaciones de Pago Urgentes
              </h3>
              <button 
                onClick={() => onViewChange('caja')}
                className="text-xs font-bold text-indigo-600 hover:underline"
              >
                Ver Caja Completa
              </button>
            </div>

            <div className="space-y-3">
              {pendingValidations.slice(0, 4).map((pv: any) => {
                const isCredit = pv.paymentStatus === 'pending_credit_approval';
                return (
                  <div key={pv.id} className="p-4 bg-slate-50 rounded-2xl border border-slate-100 flex justify-between items-center">
                    <div>
                      <span className="font-black text-xs text-slate-800">{pv.customerName || 'Cliente'}</span>
                      <div className="text-[10px] text-slate-500 font-medium mt-0.5 uppercase tracking-wider">
                        {isCredit ? 'Autorización de Crédito' : `Monto: ${formatPrice(pv.totalAmount || 0)} por ${pv.paymentMethod || 'Pago Móvil'}`}
                      </div>
                    </div>
                    <button 
                      onClick={() => onViewChange('caja')}
                      className="text-[10px] font-black uppercase bg-indigo-600 text-white hover:bg-indigo-700 px-3 py-2 rounded-xl shadow-sm transition-all"
                    >
                      Validar
                    </button>
                  </div>
                );
              })}

              {pendingValidations.length === 0 && (
                <div className="text-center py-12 text-slate-400 border border-dashed border-slate-200 rounded-2xl">
                  <CheckCircle2 size={32} className="mx-auto text-emerald-500 mb-2" />
                  <span className="font-bold text-xs text-slate-700">¡Caja totalmente al día!</span>
                  <p className="text-[10px] mt-0.5 text-slate-400">Todos los pagos han sido validados y conciliados correctamente.</p>
                </div>
              )}

              {pendingValidations.length > 4 && (
                <button 
                  onClick={() => onViewChange('caja')}
                  className="w-full text-center text-xs font-bold text-indigo-500 hover:underline pt-2"
                >
                  Y {pendingValidations.length - 4} pago(s) más. Ver todo...
                </button>
              )}
            </div>
          </div>

          {/* Quick Control Center Card */}
          <div className="space-y-6">
            <div className="bg-slate-900 text-white p-6 rounded-[32px] flex flex-col justify-between">
              <div>
                <span className="text-[10px] uppercase tracking-widest text-slate-400 font-extrabold block mb-2">Atajos de Facturación</span>
                <h4 className="text-base font-black mb-2">Panel Control de Caja</h4>
                <p className="text-slate-300 text-xs leading-relaxed">
                  Gestiona las entregas de delivery, autoriza créditos de clientes recurrentes y valida los comprobantes recibidos por Pago Móvil o Zelle.
                </p>
              </div>
              <button 
                onClick={() => onViewChange('caja')}
                className="w-full bg-white hover:bg-slate-100 text-black p-3.5 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-2 mt-6"
              >
                Abrir Control de Caja <ArrowRight size={14} />
              </button>
            </div>

            {/* Helpful cashier reminders (Replaces Finanzas direct link) */}
            <div className="bg-white p-6 rounded-[32px] border border-slate-100 shadow-sm">
              <h4 className="font-extrabold text-xs text-slate-400 uppercase tracking-wider mb-2">Recordatorios de Caja</h4>
              <ul className="text-xs text-slate-600 space-y-2 font-semibold">
                <li className="flex items-start gap-2">
                  <span className="text-emerald-500">✔</span>
                  <span>Verifica siempre la referencia del Pago Móvil en tu banco antes de validar.</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-emerald-500">✔</span>
                  <span>Registra los abonos a créditos en el módulo "Control de Caja".</span>
                </li>
              </ul>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 4. Default: Admin Dashboard
  return (
    <div className="w-full flex-1 flex flex-col space-y-5 pb-16 min-h-full">
      <ERPPageHeader
        icon={<LayoutDashboard size={20} />}
        title={`Panel General · ${settings?.restaurantName || 'Mi Restaurante'}`}
        subtitle={`Resumen ejecutivo en tiempo real · Bienvenido, ${currentUser.name}`}
        actions={
          <div className="flex items-center gap-2 flex-wrap relative z-10">
            <button
              onClick={() => onViewChange('analytics')}
              className="text-xs font-bold px-3.5 py-2 rounded-xl bg-white text-slate-700 border border-slate-200/80 hover:bg-slate-50 shadow-2xs transition-colors cursor-pointer"
            >
              Ver Estadísticas
            </button>
            <button
              onClick={() => setIsEditingLayout(!isEditingLayout)}
              className={`text-xs font-bold px-3.5 py-2 rounded-xl border transition-all cursor-pointer ${isEditingLayout ? 'btn-brand border-brand' : 'bg-white text-slate-700 border-slate-200/80 hover:bg-slate-50 shadow-2xs'}`}
            >
              {isEditingLayout ? 'Guardar Diseño' : 'Editar Dashboard'}
            </button>
            {isEditingLayout && (
              <button
                onClick={() => setShowWidgetSettings(!showWidgetSettings)}
                className="text-xs font-bold px-3.5 py-2 rounded-xl border border-brand transition-all btn-brand cursor-pointer"
              >
                Widgets
              </button>
            )}
          </div>
        }
      />

      {showWidgetSettings && isEditingLayout && (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 mb-6 shadow-xs">
          <div className="flex items-center justify-between mb-3">
            <h4 className="font-extrabold text-slate-900 text-xs uppercase tracking-wider">Gestionar Widgets Visibles</h4>
            <button
              type="button"
              onClick={() => setShowWidgetSettings(false)}
              className="text-xs font-bold text-slate-500 hover:text-slate-900 px-2.5 py-1 rounded-lg bg-slate-100 cursor-pointer"
            >
              Cerrar
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
            {Object.keys(WIDGET_CONFIGS).map(id => (
              <label key={id} className="flex items-center gap-2.5 p-2.5 bg-slate-50/70 hover:bg-slate-100 rounded-xl border border-slate-200/60 cursor-pointer">
                <input 
                  type="checkbox" 
                  checked={dashboardLayout.includes(id)}
                  onChange={() => toggleWidget(id)}
                  className="w-4 h-4 accent-brand rounded border-slate-300"
                />
                <span className="text-xs font-semibold text-slate-700">{WIDGET_CONFIGS[id].label}</span>
              </label>
            ))}
          </div>
        </div>
      )}

      {/* Draggable KPI Grid */}
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={dashboardLayout} strategy={rectSortingStrategy}>
          <div className="grid grid-cols-2 md:grid-cols-12 lg:grid-cols-12 gap-4 mb-8">
            {dashboardLayout.map(widgetId => {
              const config = WIDGET_CONFIGS[widgetId] || { span: 'col-span-1 md:col-span-6 lg:col-span-3' };
              
              return (
                <SortableItem 
                  key={widgetId} 
                  id={widgetId} 
                  isEditingLayout={isEditingLayout} 
                  className={`h-full relative group transition-all ${config.span} ${isEditingLayout ? 'cursor-grab active:cursor-grabbing ring-2 ring-blue-500/30 ring-offset-2 rounded-2xl z-10' : ''}`}
                >
                  {isEditingLayout && (
                    <div className="absolute inset-0 bg-blue-50/20 backdrop-blur-[1px] border-2 border-blue-400 border-dashed rounded-2xl z-10 flex items-center justify-center cursor-grab active:cursor-grabbing pointer-events-none">
                      <span className="text-blue-700 font-bold text-xs uppercase tracking-wider bg-white px-3 py-1.5 rounded-xl shadow-sm pointer-events-auto cursor-grab active:cursor-grabbing">Mover Panel</span>
                    </div>
                  )}

                  {widgetId === 'revenue' || widgetId === 'tables' || widgetId === 'validations' || widgetId === 'deliveries' || widgetId === 'salon_sales' || widgetId === 'delivery_sales' || widgetId === 'pickup_sales' || widgetId === 'service_time' ? (
                    <div className={`${isEditingLayout ? 'opacity-50 pointer-events-none' : ''} h-full`}>
                      {widgetId === 'revenue' && (
                        <div className="bg-white p-5 rounded-2xl shadow-2xs border border-slate-200/80 flex flex-col justify-between h-full hover:border-slate-300 transition-colors">
                          <div className="flex items-start justify-between gap-2 mb-3">
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider truncate">Venta Acumulada ({activeCurrency})</span>
                            <div className="w-9 h-9 bg-emerald-50 text-emerald-600 border border-emerald-100/80 rounded-xl flex items-center justify-center shrink-0">
                              <DollarSign size={16} />
                            </div>
                          </div>
                          <div>
                            <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight tabular-nums">{formatPrice(dashboardMetrics.totalSales)}</div>
                            <span className="text-[11px] font-semibold text-emerald-600 mt-1 block truncate tabular-nums">{formatBs(toBolivares(dashboardMetrics.totalSales))}</span>
                          </div>
                        </div>
                      )}
                      
                      {widgetId === 'tables' && (
                        <div className="bg-white p-5 rounded-2xl shadow-2xs border border-slate-200/80 flex flex-col justify-between h-full hover:border-slate-300 transition-colors">
                          <div className="flex items-start justify-between gap-2 mb-3">
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider truncate">Mesas Ocupadas</span>
                            <div className="w-9 h-9 bg-brand-soft text-brand border border-brand-soft rounded-xl flex items-center justify-center shrink-0">
                              <Users size={16} />
                            </div>
                          </div>
                          <div>
                            <div className="flex items-baseline gap-1 tabular-nums">
                              <span className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">{dashboardMetrics.activeTables}</span>
                              <span className="text-sm font-bold text-slate-400">/ {tables.length}</span>
                            </div>
                            <span className="text-[11px] font-semibold text-slate-500 mt-1 block truncate tabular-nums">{Math.round((dashboardMetrics.activeTables / Math.max(1, tables.length)) * 100)}% ocupación</span>
                          </div>
                        </div>
                      )}

                      {widgetId === 'validations' && (
                        <div className="bg-white p-5 rounded-2xl shadow-2xs border border-slate-200/80 flex flex-col justify-between h-full hover:border-slate-300 transition-colors">
                          <div className="flex items-start justify-between gap-2 mb-3">
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider truncate">Pagos por Validar</span>
                            <div className="w-9 h-9 bg-amber-50 text-amber-600 border border-amber-100/80 rounded-xl flex items-center justify-center shrink-0">
                              <Receipt size={16} />
                            </div>
                          </div>
                          <div>
                            <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight tabular-nums">{dashboardMetrics.validationsPending}</div>
                            <span className="text-[11px] font-semibold text-slate-500 mt-1 block truncate">
                              {dashboardMetrics.validationsPending === 0 ? 'Todo al día' : 'Pendientes de revisión'}
                            </span>
                          </div>
                        </div>
                      )}

                      {widgetId === 'deliveries' && (
                        <div className="bg-white p-5 rounded-2xl shadow-2xs border border-slate-200/80 flex flex-col justify-between h-full hover:border-slate-300 transition-colors">
                          <div className="flex items-start justify-between gap-2 mb-3">
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider truncate">Delivery Activos</span>
                            <div className="w-9 h-9 bg-orange-50 text-orange-600 border border-orange-100/80 rounded-xl flex items-center justify-center shrink-0">
                              <ShoppingBag size={16} />
                            </div>
                          </div>
                          <div>
                            <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight tabular-nums">{dashboardMetrics.activeDeliveries}</div>
                            <span className="text-[11px] font-semibold text-slate-500 mt-1 block truncate">
                              {dashboardMetrics.activeDeliveries === 0 ? 'Sin envíos en curso' : 'En curso hoy'}
                            </span>
                          </div>
                        </div>
                      )}
                      
                      {widgetId === 'salon_sales' && (
                        <div className="bg-white p-5 rounded-2xl shadow-2xs border border-slate-200/80 flex flex-col justify-between h-full hover:border-slate-300 transition-colors">
                          <div className="flex items-start justify-between gap-2 mb-3">
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider truncate">Ventas Salón</span>
                            <div className="w-9 h-9 bg-indigo-50 text-indigo-600 border border-indigo-100/80 rounded-xl flex items-center justify-center shrink-0">
                              <Users size={16} />
                            </div>
                          </div>
                          <div>
                            <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight tabular-nums">{formatPrice(salesByChannel.salon)}</div>
                            <span className="text-[11px] font-semibold text-slate-500 mt-1 block truncate tabular-nums">{dashboardMetrics.salonCount} pedidos</span>
                          </div>
                        </div>
                      )}
                      
                      {widgetId === 'pickup_sales' && (
                        <div className="bg-white p-5 rounded-2xl shadow-2xs border border-slate-200/80 flex flex-col justify-between h-full hover:border-slate-300 transition-colors">
                          <div className="flex items-start justify-between gap-2 mb-3">
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider truncate">Ventas Retiro</span>
                            <div className="w-9 h-9 bg-amber-50 text-amber-600 border border-amber-100/80 rounded-xl flex items-center justify-center shrink-0">
                              <ShoppingBag size={16} />
                            </div>
                          </div>
                          <div>
                            <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight tabular-nums">{formatPrice(salesByChannel.pickup)}</div>
                            <span className="text-[11px] font-semibold text-slate-500 mt-1 block truncate tabular-nums">{dashboardMetrics.pickupCount} pedidos</span>
                          </div>
                        </div>
                      )}
                      
                      {widgetId === 'delivery_sales' && (
                        <div className="bg-white p-5 rounded-2xl shadow-2xs border border-slate-200/80 flex flex-col justify-between h-full hover:border-slate-300 transition-colors">
                          <div className="flex items-start justify-between gap-2 mb-3">
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider truncate">Ventas Delivery</span>
                            <div className="w-9 h-9 bg-violet-50 text-violet-600 border border-violet-100/80 rounded-xl flex items-center justify-center shrink-0">
                              <Smartphone size={16} />
                            </div>
                          </div>
                          <div>
                            <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight tabular-nums">{formatPrice(salesByChannel.delivery)}</div>
                            <span className="text-[11px] font-semibold text-slate-500 mt-1 block truncate tabular-nums">{dashboardMetrics.deliveryCount} pedidos</span>
                          </div>
                        </div>
                      )}
                      
                      {widgetId === 'service_time' && (
                        <div className="bg-white p-5 rounded-2xl shadow-2xs border border-slate-200/80 flex flex-col justify-between h-full hover:border-slate-300 transition-colors">
                          <div className="flex items-start justify-between gap-2 mb-3">
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider truncate">Prom. Ciclo Servicio</span>
                            <div className="w-9 h-9 bg-brand-soft text-brand border border-brand-soft rounded-xl flex items-center justify-center shrink-0">
                              <Clock size={16} />
                            </div>
                          </div>
                          <div>
                            <div className="flex items-baseline gap-1 tabular-nums">
                              <span className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">{avgServiceTime}</span>
                              <span className="text-sm font-bold text-slate-400">min</span>
                            </div>
                            <span className="text-[11px] font-semibold text-slate-500 mt-1 block truncate">Mesa abierta a cobro</span>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className={`${isEditingLayout ? 'opacity-50 pointer-events-none' : ''} h-full`}>
                      {widgetId === 'alerts' && (
                        <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-2xs h-full">
                          <div className="flex items-center gap-3.5 mb-5">
                            <div className="w-10 h-10 bg-rose-50 text-rose-600 border border-rose-100 rounded-xl flex items-center justify-center shrink-0">
                              <Bell size={18} />
                            </div>
                            <div>
                              <h3 className="font-extrabold text-slate-900 text-sm sm:text-base">Alertas de Operación Activas</h3>
                              <p className="text-xs font-medium text-slate-500">Notificaciones urgentes que requieren atención</p>
                            </div>
                          </div>
                          
                          <div className="space-y-2.5">
                            <AnimatePresence>
                              {mockAlerts.length > 0 ? mockAlerts.map(alert => (
                                <motion.div 
                                  key={alert.id}
                                  initial={{ opacity: 0, y: 10 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  className={`p-3.5 rounded-xl flex items-start gap-3 border ${
                                    alert.type === 'critical' ? 'bg-rose-50/50 border-rose-100' :
                                    alert.type === 'warning' ? 'bg-amber-50/50 border-amber-100' :
                                    'bg-blue-50/50 border-blue-100'
                                  }`}
                                >
                                  <div className={`mt-0.5 ${
                                    alert.type === 'critical' ? 'text-rose-500' :
                                    alert.type === 'warning' ? 'text-amber-500' :
                                    'text-blue-500'
                                  }`}>
                                    <AlertCircle size={16} />
                                  </div>
                                  <div className="flex-1">
                                    <p className="font-bold text-slate-900 text-xs sm:text-sm">{alert.title}</p>
                                    <p className="text-xs text-slate-600 mt-0.5">{alert.desc}</p>
                                  </div>
                                  <span className="text-[10px] font-bold text-slate-400 uppercase">{alert.time}</span>
                                </motion.div>
                              )) : (
                                <div className="p-8 text-center bg-slate-50 rounded-xl border border-slate-200/70 border-dashed">
                                  <CheckCircle2 size={28} className="mx-auto text-emerald-500 mb-2" />
                                  <p className="font-bold text-slate-800 text-sm">Todo operando con normalidad</p>
                                  <p className="text-xs text-slate-500 mt-0.5">No hay alertas críticas pendientes</p>
                                </div>
                              )}
                            </AnimatePresence>
                          </div>
                        </div>
                      )}
                      
                      {widgetId === 'salon' && (
                        <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-2xs h-full flex flex-col">
                          <div className="flex items-center justify-between mb-5">
                            <div>
                              <h3 className="font-extrabold text-base text-slate-900">Salón</h3>
                              <p className="text-slate-400 text-xs font-medium">Estado del Comedor</p>
                            </div>
                            <div className="w-10 h-10 bg-brand-soft text-brand border border-brand-soft rounded-xl flex items-center justify-center">
                              <Users size={18} />
                            </div>
                          </div>
                          
                          <div className="space-y-2.5 mb-6">
                            <div className="flex justify-between items-center bg-slate-50 p-3.5 rounded-xl border border-slate-100">
                              <span className="font-semibold text-slate-600 text-xs">Ocupación</span>
                              <span className="font-extrabold text-lg text-slate-900 tabular-nums">{Math.round((dashboardMetrics.activeTables / Math.max(1, tables.length)) * 100)}%</span>
                            </div>
                            <div className="flex justify-between items-center bg-slate-50 p-3.5 rounded-xl border border-slate-100">
                              <span className="font-semibold text-slate-600 text-xs">Mesas Libres</span>
                              <span className="font-extrabold text-lg text-slate-900 tabular-nums">{tables.length - dashboardMetrics.activeTables}</span>
                            </div>
                          </div>
                          
                          <div className="mt-auto pt-3 border-t border-slate-100">
                            <button 
                              onClick={() => onViewChange('salon')}
                              className="w-full btn-brand py-2.5 px-4 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer"
                            >
                              Ver Mapa de Mesas
                              <ArrowRight size={14} />
                            </button>
                          </div>
                        </div>
                      )}
                      
                      {widgetId === 'caja' && (
                        <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-2xs h-full flex flex-col">
                          <div className="flex items-center justify-between mb-5">
                            <div>
                              <h3 className="font-extrabold text-base text-slate-900">Caja</h3>
                              <p className="text-slate-400 text-xs font-medium">Flujo de Efectivo</p>
                            </div>
                            <div className="w-10 h-10 bg-amber-50 text-amber-600 border border-amber-100 rounded-xl flex items-center justify-center">
                              <Receipt size={18} />
                            </div>
                          </div>
                          
                          <div className="space-y-2.5 mb-6">
                            <div className="flex justify-between items-center bg-slate-50 p-3.5 rounded-xl border border-slate-100">
                              <span className="font-semibold text-slate-600 text-xs">Por Validar</span>
                              <span className="font-extrabold text-lg text-slate-900 tabular-nums">{dashboardMetrics.validationsPending}</span>
                            </div>
                            <div className="flex justify-between items-center bg-slate-50 p-3.5 rounded-xl border border-slate-100">
                              <span className="font-semibold text-slate-600 text-xs">Tasa del Día</span>
                              <span className="font-extrabold text-lg text-emerald-600 tabular-nums">{exchangeRate} Bs</span>
                            </div>
                          </div>
                          
                          <div className="mt-auto pt-3 border-t border-slate-100">
                            <button 
                              onClick={() => onViewChange('caja')}
                              className="w-full btn-brand py-2.5 px-4 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer"
                            >
                              Ir a Caja
                              <ArrowRight size={14} />
                            </button>
                          </div>
                        </div>
                      )}
                      
                      {widgetId === 'cocina' && (() => {
                        const activeSessionIds = new Set(activeSessions.map(s => s.id));
                        const liveKitchenCount = kitchenOrders.filter(
                          o => o.status !== 'completed' && o.status !== 'delivered' && (!o.sessionId || activeSessionIds.has(o.sessionId))
                        ).length;
                        return (
                        <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-2xs h-full flex flex-col">
                          <div className="flex items-center justify-between mb-5">
                            <div>
                              <h3 className="font-extrabold text-base text-slate-900">Cocina</h3>
                              <p className="text-slate-400 text-xs font-medium">
                                {(settings as any)?.kitchenMode === 'direct_print' ? 'Impresión Directa · Monitor KDS' : 'Producción KDS'}
                              </p>
                            </div>
                            <div className="w-10 h-10 bg-rose-50 text-rose-600 border border-rose-100 rounded-xl flex items-center justify-center">
                              <Flame size={18} />
                            </div>
                          </div>
                          
                          <div className="space-y-2.5 mb-6">
                            <div className="flex justify-between items-center bg-slate-50 p-3.5 rounded-xl border border-slate-100">
                              <span className="font-semibold text-slate-600 text-xs">Órdenes Activas</span>
                              <span className="font-extrabold text-lg text-slate-900 tabular-nums">{liveKitchenCount}</span>
                            </div>
                            <div className="flex justify-between items-center bg-slate-50 p-3.5 rounded-xl border border-slate-100">
                              <span className="font-semibold text-slate-600 text-xs">Estado General</span>
                              <span className={`font-bold text-[11px] px-2.5 py-0.5 rounded-lg border ${
                                liveKitchenCount > 10
                                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                                  : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              }`}>
                                {liveKitchenCount > 10 ? 'Alta Demanda' : 'Operativo'}
                              </span>
                            </div>
                          </div>
                          
                          <div className="mt-auto pt-3 border-t border-slate-100">
                            <button 
                              type="button"
                              onClick={() => onViewChange('kitchen')}
                              className="w-full btn-brand py-2.5 px-4 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer"
                            >
                              Ver KDS
                              <ArrowRight size={14} />
                            </button>
                          </div>
                        </div>
                        );
                      })()}
                      
                      {widgetId === 'chat' && (
                        <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-2xs h-full flex flex-col">
                          <div className="flex items-center justify-between mb-5">
                            <div>
                              <h3 className="font-extrabold text-base text-slate-900">Comunicación</h3>
                              <p className="text-slate-400 text-xs font-medium">Equipo y Staff</p>
                            </div>
                            <div className="w-10 h-10 bg-indigo-50 text-indigo-600 border border-indigo-100 rounded-xl flex items-center justify-center relative">
                              <Users size={18} />
                              {chatsCount > 0 && (
                                <span className="absolute -top-1 -right-1 w-3 h-3 bg-rose-500 rounded-full border-2 border-white"></span>
                              )}
                            </div>
                          </div>
                          
                          <div className="space-y-2.5 mb-6">
                            <div className="flex justify-between items-center bg-slate-50 p-3.5 rounded-xl border border-slate-100">
                              <span className="font-semibold text-slate-600 text-xs">Mensajes Nuevos</span>
                              <span className="font-extrabold text-lg text-slate-900 tabular-nums">{chatsCount}</span>
                            </div>
                            <div className="flex justify-between items-center bg-slate-50 p-3.5 rounded-xl border border-slate-100">
                              <span className="font-semibold text-slate-600 text-xs">Equipo Conectado</span>
                              <span className="font-extrabold text-lg text-slate-900 tabular-nums">4</span>
                            </div>
                          </div>
                          
                          <div className="mt-auto pt-3 border-t border-slate-100">
                            <button 
                              onClick={() => onViewChange('chat')}
                              className="w-full btn-brand py-2.5 px-4 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer"
                            >
                              Abrir Chat Interno
                              <ArrowRight size={14} />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </SortableItem>
              );
            })}
          </div>
        </SortableContext>
      </DndContext>
    </div>
  );
}
