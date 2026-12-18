import React, { useState, useEffect, useMemo } from 'react';
import { 
  Users, 
  Phone, 
  MapPin, 
  UserPlus, 
  Trash2, 
  Smile, 
  Frown, 
  Meh, 
  Coins, 
  Search, 
  Plus, 
  CheckCircle,
  TrendingUp,
  AlertCircle,
  Calendar,
  DollarSign,
  ShoppingBag,
  Clipboard,
  Check,
  Edit,
  Save,
  X,
  MessageCircle,
  ExternalLink,
  Award,
  Clock,
  Utensils,
  ChevronRight,
  ChevronLeft,
  Filter,
  ArrowUpDown,
  ArrowLeft,
  Star,
  Wallet,
  Building2,
  ArrowDownCircle,
  ArrowUpCircle
} from 'lucide-react';
import { collection, onSnapshot, doc, updateDoc, addDoc, deleteDoc, collectionGroup } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { motion, AnimatePresence } from 'motion/react';
import NumericInput from '../components/NumericInput';
import { useBookmarks } from '../lib/bookmarks';
import { useCurrency } from '../context/CurrencyContext';
import ERPPageHeader from '../components/ERPPageHeader';
import { useRestaurantData, DEFAULT_PAYMENT_METHODS } from '../hooks/useRestaurantData';
import { findAccountsForMethod, getPaymentMethodDisplayName } from '../lib/financeAccounts';

export default function CRMView() {
  const { isBookmarked, toggleBookmark } = useBookmarks();
  const { activeCurrency, currencySymbol, formatPrice } = useCurrency();
  const { settings, financeAccounts } = useRestaurantData();
  const [clients, setClients] = useState<any[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [allOrders, setAllOrders] = useState<any[]>([]);
  const [abonoLedger, setAbonoLedger] = useState<any[]>([]);
  
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<'all' | 'vip' | 'debtors' | 'with_credit' | 'frequent' | 'new'>('all');
  const [orderByField, setOrderByField] = useState<'name' | 'spend' | 'orders' | 'debt' | 'creditBalance' | 'date'>('name');
  
  const [isLoading, setIsLoading] = useState(true);
  const [activeProfileTab, setActiveProfileTab] = useState<'history' | 'abonos' | 'details'>('history');
  const [deleteConfirmClient, setDeleteConfirmClient] = useState<{ id: string; name: string } | null>(null);
  const [isDeletingClient, setIsDeletingClient] = useState(false);
  const [crmToast, setCrmToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const showCrmToast = (msg: string, type: 'success' | 'error' = 'success') => {
    setCrmToast({ msg, type });
    setTimeout(() => setCrmToast(null), 3500);
  };

  // Listen for global search selection
  useEffect(() => {
    const handleSelectCustomer = (e: any) => {
      if (e.detail?.clientId) {
        setSelectedClientId(e.detail.clientId);
      }
    };
    window.addEventListener('select_customer', handleSelectCustomer);
    return () => window.removeEventListener('select_customer', handleSelectCustomer);
  }, []);
  
  // Registration Modal State
  const [isAddingClient, setIsAddingClient] = useState(false);
  const [cliName, setCliName] = useState('');
  const [cliPhone, setCliPhone] = useState('');
  const [cliAddress, setCliAddress] = useState('');
  const [cliCedula, setCliCedula] = useState('');
  const [cliCorreo, setCliCorreo] = useState('');
  const [cliSentiment, setCliSentiment] = useState<'happy' | 'neutral' | 'sad'>('happy');
  const [cliNotes, setCliNotes] = useState('');
  const [formError, setFormError] = useState('');

  // Profile Edit State
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editCedula, setEditCedula] = useState('');
  const [editCorreo, setEditCorreo] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [saveSuccessFeedback, setSaveSuccessFeedback] = useState(false);
  
  // Clipboard copy state
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [mobileShowDetail, setMobileShowDetail] = useState(false);

  // Saldar Deuda Modal State
  const [isSaldarModalOpen, setIsSaldarModalOpen] = useState(false);
  const [saldarClient, setSaldarClient] = useState<any | null>(null);
  const [saldarMethod, setSaldarMethod] = useState<string>('cash');
  const [saldarFinanceAccountId, setSaldarFinanceAccountId] = useState<string>('');
  const [saldarAmount, setSaldarAmount] = useState<string>('0');
  const [saldarReference, setSaldarReference] = useState('');
  const [saldarError, setSaldarError] = useState('');

  const enabledSaldarMethods = useMemo(() => {
    const raw = Array.isArray(settings?.paymentMethodsList) && settings.paymentMethodsList.length > 0
      ? settings.paymentMethodsList
      : DEFAULT_PAYMENT_METHODS;
    return raw.filter((m: any) => m && m.enabled !== false && m.id !== 'credito' && m.id !== 'saldo_favor');
  }, [settings?.paymentMethodsList]);

  const selectedSaldarMethodObj = useMemo(
    () => enabledSaldarMethods.find((m: any) => m.id === saldarMethod) || enabledSaldarMethods[0] || null,
    [enabledSaldarMethods, saldarMethod]
  );

  const saldarCompatibleAccounts = useMemo(
    () => findAccountsForMethod(financeAccounts, saldarMethod, selectedSaldarMethodObj),
    [financeAccounts, saldarMethod, selectedSaldarMethodObj]
  );

  const saldarAccountOptions = useMemo(() => {
    const active = financeAccounts.filter(a => a.isActive !== false);
    return saldarCompatibleAccounts.length > 0 ? saldarCompatibleAccounts : active;
  }, [financeAccounts, saldarCompatibleAccounts]);

  useEffect(() => {
    if (!isSaldarModalOpen) return;
    if (saldarAccountOptions.length > 0 && !saldarAccountOptions.some(a => a.id === saldarFinanceAccountId)) {
      setSaldarFinanceAccountId(saldarAccountOptions[0].id);
    }
  }, [isSaldarModalOpen, saldarAccountOptions, saldarFinanceAccountId]);

  // Load core collections
  useEffect(() => {
    const unsubClients = onSnapshot(collection(db, 'clients'), (snap) => {
      setClients(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      setIsLoading(false);
    });

    const unsubSessions = onSnapshot(collection(db, 'sessions'), (snap) => {
      setSessions(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    });

    const unsubOrders = onSnapshot(collectionGroup(db, 'orders'), (snap) => {
      setAllOrders(snap.docs.map(d => ({ id: d.id, path: d.ref.path, ...d.data() })));
    });

    const unsubAbonos = onSnapshot(collection(db, 'client_abono_ledger'), (snap) => {
      const docs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      docs.sort((a: any, b: any) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime());
      setAbonoLedger(docs);
    });

    return () => {
      unsubClients();
      unsubSessions();
      unsubOrders();
      unsubAbonos();
    };
  }, []);

  // Selected client is null by default so that the full client list table is shown first.

  // Compute calculated values for each client (LTV, total orders, relationship status)
  const enrichedClients = useMemo(() => {
    return clients.map(client => {
      const cleanPhone = client.phone ? client.phone.replace(/\D/g, '') : '';
      const clientNameLower = client.name ? client.name.toLowerCase().trim() : '';

      // Match sessions by multiple criteria: Client ID, Cedula, Name, or Phone
      const clientSessions = sessions.filter((s: any) => {
        const clientCedulaLower = client.cedula ? client.cedula.toString().trim().toLowerCase() : '';

        // 1. Direct Client ID Match (including s.clientId)
        const sClientId = s.clientId || 
                          s.payment?.creditClient?.clientId || 
                          s.pendingPayment?.creditClient?.clientId || 
                          s.payment?.client?.clientId || 
                          s.pendingPayment?.client?.clientId;
        if (sClientId && sClientId === client.id) return true;

        // 2. Cedula Match
        const sCedula = s.payment?.creditClient?.cedula || 
                        s.pendingPayment?.creditClient?.cedula || 
                        s.payment?.client?.cedula || 
                        s.pendingPayment?.client?.cedula ||
                        s.cedula;
        if (clientCedulaLower && sCedula) {
          const c1 = clientCedulaLower.replace(/\D/g, '');
          const c2 = sCedula.toString().trim().replace(/\D/g, '');
          if (c1 && c2 && c1 === c2) return true;
        }

        // 3. Name Match (Fuzzy / overlapping match)
        const sNameLower = (s.customerName || '').toLowerCase().trim();
        const sCreditNameLower = (s.payment?.creditClient?.nombre || 
                                  s.pendingPayment?.creditClient?.nombre || 
                                  s.payment?.client?.nombre || 
                                  s.pendingPayment?.client?.nombre || '').toLowerCase().trim();

        const cleanWords = (str: string) => str.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9\s]/g, "").split(/\s+/).filter(w => w.length > 2);
        
        const isFuzzyMatch = (a: string, b: string) => {
          if (!a || !b) return false;
          const wordsA = cleanWords(a);
          const wordsB = cleanWords(b);
          if (wordsA.length === 0 || wordsB.length === 0) return false;
          
          let overlaps = 0;
          for (const wA of wordsA) {
            for (const wB of wordsB) {
              if (wA === wB || (wA.length >= 5 && wB.length >= 5 && (wA.startsWith(wB.substring(0, 5)) || wB.startsWith(wA.substring(0, 5))))) {
                overlaps++;
              }
            }
          }
          return overlaps >= 1;
        };

        const hasNameMatch = isFuzzyMatch(sNameLower, clientNameLower) || 
                             isFuzzyMatch(sCreditNameLower, clientNameLower);

        // 4. Phone Match
        const sPhones = [
          s.customerPhone,
          s.payment?.creditClient?.tlf,
          s.pendingPayment?.creditClient?.tlf,
          s.payment?.client?.tlf,
          s.pendingPayment?.client?.tlf,
          s.phone
        ].map(p => p ? p.toString().replace(/\D/g, '') : '').filter(Boolean);

        const hasPhoneMatch = cleanPhone && sPhones.some(sp => sp && (sp.includes(cleanPhone) || cleanPhone.includes(sp)));

        return hasNameMatch || hasPhoneMatch;
      });

      // Filter completed/paid sessions to calculate total spend
      const completedSessions = clientSessions.filter((s: any) => 
        s.status === 'completed' || s.status === 'closed' || s.paymentStatus === 'validated'
      );

      const totalSpend = completedSessions.reduce((sum, s) => {
        const amt = s.totalAmount !== undefined && s.totalAmount !== null && s.totalAmount > 0 
          ? s.totalAmount 
          : (s.payment?.totalUSD || s.pendingPayment?.totalUSD || 0);
        return sum + amt;
      }, 0);
      const totalOrdersCount = clientSessions.length;
      const averageOrderValue = totalOrdersCount > 0 ? totalSpend / totalOrdersCount : 0;

      // Status tags
      const isVIP = totalSpend >= 150 || (totalOrdersCount >= 5 && client.sentiment === 'happy');
      const isFrequent = totalOrdersCount >= 3;
      const isNew = client.createdAt ? (Date.now() - new Date(client.createdAt).getTime()) < 7 * 24 * 60 * 60 * 1000 : false;
      const isDebtor = (client.debt || 0) > 0;
      const creditBalance = Number(client.creditBalance || 0);
      const hasCreditBalance = creditBalance > 0;

      return {
        ...client,
        creditBalance,
        hasCreditBalance,
        sessions: clientSessions,
        totalSpend,
        totalOrdersCount,
        averageOrderValue,
        isVIP,
        isFrequent,
        isNew,
        isDebtor
      };
    });
  }, [clients, sessions]);

  // Filter and sort clients list
  const filteredClients = useMemo(() => {
    let list = enrichedClients.filter(c => {
      const query = searchQuery.toLowerCase();
      const matchesSearch = 
        (c.name || '').toLowerCase().includes(query) ||
        (c.phone || '').includes(query) ||
        (c.cedula || '').toLowerCase().includes(query) ||
        (c.address || '').toLowerCase().includes(query);

      if (!matchesSearch) return false;

      switch (activeFilter) {
        case 'vip':
          return c.isVIP;
        case 'debtors':
          return c.isDebtor;
        case 'with_credit':
          return c.hasCreditBalance;
        case 'frequent':
          return c.isFrequent;
        case 'new':
          return c.isNew;
        case 'all':
        default:
          return true;
      }
    });

    // Apply sorting
    return [...list].sort((a, b) => {
      switch (orderByField) {
        case 'spend':
          return b.totalSpend - a.totalSpend;
        case 'orders':
          return b.totalOrdersCount - a.totalOrdersCount;
        case 'debt':
          return (b.debt || 0) - (a.debt || 0);
        case 'creditBalance':
          return (b.creditBalance || 0) - (a.creditBalance || 0);
        case 'date':
          return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
        case 'name':
        default:
          return (a.name || '').localeCompare(b.name || '');
      }
    });
  }, [enrichedClients, searchQuery, activeFilter, orderByField]);

  // Selected client details
  const selectedClient = useMemo(() => {
    return enrichedClients.find(c => c.id === selectedClientId) || null;
  }, [enrichedClients, selectedClientId]);

  // Sync profile editing fields when client changes or editing begins
  useEffect(() => {
    if (selectedClient) {
      setEditName(selectedClient.name || '');
      setEditPhone(selectedClient.phone || '');
      setEditAddress(selectedClient.address || '');
      setEditCedula(selectedClient.cedula || '');
      setEditCorreo(selectedClient.correo || '');
      setEditNotes(selectedClient.notes || '');
    }
  }, [selectedClient, isEditingProfile]);

  // Extract individual ordered items from allOrders belonging to the selected client's sessions
  const selectedClientOrdersWithItems = useMemo(() => {
    if (!selectedClient) return [];

    const sessionIds = selectedClient.sessions.map((s: any) => s.id);
    
    return selectedClient.sessions.map((session: any) => {
      // Find orders matching this sessionId (from path prefix or explicit field)
      const items = allOrders.filter(o => {
        if (o.sessionId === session.id) return true;
        if (o.path) {
          const parts = o.path.split('/');
          return parts[1] === session.id;
        }
        return false;
      });

      return {
        ...session,
        items
      };
    }).sort((a: any, b: any) => new Date(b.startTime || 0).getTime() - new Date(a.startTime || 0).getTime());
  }, [selectedClient, allOrders]);

  const selectedClientAbonos = useMemo(() => {
    if (!selectedClient) return [];
    return abonoLedger.filter(entry => entry.clientId === selectedClient.id);
  }, [abonoLedger, selectedClient]);

  // Create client
  const handleAddClient = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!cliName.trim() || !cliPhone.trim()) {
      setFormError('El nombre y el teléfono son campos requeridos.');
      return;
    }

    try {
      const docRef = await addDoc(collection(db, 'clients'), {
        name: cliName.trim(),
        phone: cliPhone.trim(),
        address: cliAddress.trim(),
        cedula: cliCedula.trim(),
        correo: cliCorreo.trim(),
        sentiment: cliSentiment,
        debt: 0,
        notes: cliNotes.trim(),
        createdAt: new Date().toISOString()
      });
      
      // Select the newly added client automatically
      setSelectedClientId(docRef.id);
      
      // Reset form & close modal
      setCliName('');
      setCliPhone('');
      setCliAddress('');
      setCliCedula('');
      setCliCorreo('');
      setCliSentiment('happy');
      setCliNotes('');
      setIsAddingClient(false);
    } catch (err) {
      console.error('Error adding client:', err);
      setFormError('Hubo un error al registrar el cliente.');
    }
  };

  // Update client details
  const handleUpdateClient = async () => {
    if (!selectedClientId) return;
    try {
      await updateDoc(doc(db, 'clients', selectedClientId), {
        name: editName.trim(),
        phone: editPhone.trim(),
        address: editAddress.trim(),
        cedula: editCedula.trim(),
        correo: editCorreo.trim(),
        notes: editNotes.trim()
      });
      setIsEditingProfile(false);
      setSaveSuccessFeedback(true);
      setTimeout(() => setSaveSuccessFeedback(false), 3000);
    } catch (err) {
      console.error('Error updating client profile:', err);
    }
  };

  // Quick Save Comments only
  const handleSaveNotesOnly = async () => {
    if (!selectedClientId) return;
    try {
      await updateDoc(doc(db, 'clients', selectedClientId), {
        notes: editNotes.trim()
      });
      setSaveSuccessFeedback(true);
      setTimeout(() => setSaveSuccessFeedback(false), 3000);
    } catch (err) {
      console.error('Error saving comments:', err);
    }
  };

  // Open modal to clear/saldar client debt
  const openSaldarModal = (client: any) => {
    const firstMethodId = enabledSaldarMethods[0]?.id || 'cash';
    const firstAccounts = findAccountsForMethod(financeAccounts, firstMethodId, enabledSaldarMethods[0]);
    const fallbackAccounts = financeAccounts.filter(a => a.isActive !== false);
    const initialAccount = (firstAccounts[0] || fallbackAccounts[0])?.id || '';

    setSaldarClient(client);
    setSaldarAmount(Number(client.debt || 0).toFixed(2));
    setSaldarMethod(firstMethodId);
    setSaldarFinanceAccountId(initialAccount);
    setSaldarReference('');
    setSaldarError('');
    setIsSaldarModalOpen(true);
  };

  const handleSaldarDeudaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!saldarClient) return;
    setSaldarError('');

    const amountPaid = Number(saldarAmount);
    if (isNaN(amountPaid) || amountPaid <= 0) {
      setSaldarError('Por favor ingrese un monto válido para saldar.');
      return;
    }

    if (selectedSaldarMethodObj?.requiresReference && !saldarReference.trim()) {
      setSaldarError(`El método ${selectedSaldarMethodObj.name} requiere un número de referencia.`);
      return;
    }

    const selectedAccount = saldarAccountOptions.find(a => a.id === saldarFinanceAccountId) || saldarAccountOptions[0];

    try {
      const remainingDebt = Math.max(0, Number(((saldarClient.debt || 0) - amountPaid).toFixed(2)));
      const nowIso = new Date().toISOString();
      
      // 1. Update client's debt in firestore
      await updateDoc(doc(db, 'clients', saldarClient.id), {
        debt: remainingDebt
      });

      // 2. Add manual finance entry as income (Cobro de Crédito) traced to bank/box
      await addDoc(collection(db, 'finance_entries'), {
        type: 'income',
        category: 'Cobro de Crédito',
        amount: amountPaid,
        description: `Cobro de crédito saldado desde CRM para ${saldarClient.name}${saldarReference ? ` (Ref: ${saldarReference})` : ''}`,
        timestamp: nowIso,
        isFiscal: false,
        paymentMethod: saldarMethod,
        paymentReference: saldarReference.trim() || undefined,
        ...(selectedAccount ? {
          financeAccountId: selectedAccount.id,
          financeAccountName: selectedAccount.name
        } : {}),
        isAutomatic: false
      });

      // 3. Add to general cash desk transactions
      await addDoc(collection(db, 'transactions'), {
        sessionId: `crm-debt-${saldarClient.id}-${Date.now()}`,
        amount: amountPaid,
        method: saldarMethod,
        reference: saldarReference.trim() || 'Cobro CRM',
        timestamp: nowIso,
        approvedBy: 'CRM (Caja)',
        clientId: saldarClient.id,
        clientName: saldarClient.name,
        ...(selectedAccount ? {
          receivedFinanceAccountId: selectedAccount.id,
          receivedFinanceAccountName: selectedAccount.name
        } : {})
      });

      setIsSaldarModalOpen(false);
      setSaldarClient(null);
    } catch (err) {
      console.error('Error processing debt payment:', err);
      setSaldarError('Error procesando el abono de deuda.');
    }
  };

  // Delete client (in-app confirmation modal)
  const handleDeleteClient = (id: string) => {
    const target = clients.find(c => c.id === id);
    setDeleteConfirmClient({ id, name: target?.name || 'este cliente' });
  };

  const executeDeleteClient = async () => {
    if (!deleteConfirmClient || isDeletingClient) return;
    setIsDeletingClient(true);
    try {
      await deleteDoc(doc(db, 'clients', deleteConfirmClient.id));
      if (selectedClientId === deleteConfirmClient.id) {
        setSelectedClientId(null);
      }
      showCrmToast(`Cliente "${deleteConfirmClient.name}" eliminado del CRM.`, 'success');
      setDeleteConfirmClient(null);
    } catch (err) {
      console.error('Error deleting client:', err);
      showCrmToast('No se pudo eliminar el cliente.', 'error');
    } finally {
      setIsDeletingClient(false);
    }
  };

  // Update Client Sentiment
  const updateClientSentiment = async (id: string, sent: 'happy' | 'neutral' | 'sad') => {
    try {
      await updateDoc(doc(db, 'clients', id), { sentiment: sent });
    } catch (err) {
      console.error('Error updating sentiment:', err);
    }
  };

  // Copy to clipboard helper
  const copyToClipboard = (text: string, id: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  // General metrics for the entire CRM dashboard
  const globalMetrics = useMemo(() => {
    const totalCount = enrichedClients.length;
    const happyCount = enrichedClients.filter(c => c.sentiment === 'happy').length;
    const happyPercent = totalCount > 0 ? Math.round((happyCount / totalCount) * 100) : 100;
    const totalDebtAmount = enrichedClients.reduce((sum, c) => sum + (c.debt || 0), 0);
    const totalCreditBalanceAmount = enrichedClients.reduce((sum, c) => sum + (c.creditBalance || 0), 0);
    
    // Average lifetime spend
    const clientsWithSpend = enrichedClients.filter(c => c.totalSpend > 0);
    const averageLTV = clientsWithSpend.length > 0 
      ? clientsWithSpend.reduce((sum, c) => sum + c.totalSpend, 0) / clientsWithSpend.length 
      : 0;

    return {
      totalCount,
      happyPercent,
      totalDebtAmount,
      totalCreditBalanceAmount,
      averageLTV
    };
  }, [enrichedClients]);

  // Color generator for avatar badges based on initials
  const getAvatarColor = (name: string) => {
    const colors = [
      'bg-indigo-100 text-indigo-700 border-indigo-200',
      'bg-emerald-100 text-emerald-700 border-emerald-200',
      'bg-amber-100 text-amber-700 border-amber-200',
      'bg-rose-100 text-rose-700 border-rose-200',
      'bg-sky-100 text-sky-700 border-sky-200',
      'bg-fuchsia-100 text-fuchsia-700 border-fuchsia-200',
      'bg-slate-100 text-slate-700 border-slate-200'
    ];
    const code = name.charCodeAt(0) + (name.charCodeAt(1) || 0);
    return colors[code % colors.length];
  };

  return (
    <div className="w-full space-y-5 pb-16" id="crm-enterprise-view">
      {!(isAddingClient || (isSaldarModalOpen && saldarClient)) && (
        <>
      <ERPPageHeader
        icon={<Users size={20} />}
        title="Clientes y CRM"
        subtitle="Directorio de clientes, créditos, valor de vida (LTV) e historial"
        actions={
          <button
            onClick={() => setIsAddingClient(true)}
            className="btn-brand font-bold text-xs px-4 py-2 rounded-xl flex items-center gap-2 transition-all cursor-pointer"
          >
            <UserPlus size={15} />
            <span>Registrar Cliente</span>
          </button>
        }
      />

      {/* GLOBAL METRICS / CLIENT METRICS BENTO GRID */}
      {!selectedClient ? (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5 shrink-0">
          <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-2xs flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-brand-soft text-brand border border-brand-soft flex items-center justify-center shrink-0">
              <Users size={19} />
            </div>
            <div className="min-w-0">
              <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wide leading-tight">Clientes Totales</span>
              <span className="text-xl font-extrabold text-slate-900 tracking-tight mt-0.5 block tabular-nums">{globalMetrics.totalCount}</span>
            </div>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-2xs flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-100/80 flex items-center justify-center shrink-0">
              <Smile size={19} />
            </div>
            <div className="min-w-0">
              <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wide leading-tight">Satisfacción</span>
              <span className="text-xl font-extrabold text-emerald-600 tracking-tight mt-0.5 block tabular-nums">{globalMetrics.happyPercent}%</span>
            </div>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-2xs flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 border border-rose-100/80 flex items-center justify-center shrink-0">
              <Coins size={19} />
            </div>
            <div className="min-w-0">
              <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wide leading-tight">Por Cobrar (CxC)</span>
              <span className="text-xl font-extrabold text-rose-600 tracking-tight mt-0.5 block tabular-nums">{formatPrice(globalMetrics.totalDebtAmount)}</span>
            </div>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-2xs flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200/70 flex items-center justify-center shrink-0">
              <Wallet size={19} />
            </div>
            <div className="min-w-0">
              <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wide leading-tight">Saldos a Favor</span>
              <span className="text-xl font-extrabold text-emerald-700 tracking-tight mt-0.5 block tabular-nums">{formatPrice(globalMetrics.totalCreditBalanceAmount)}</span>
            </div>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-2xs flex items-center gap-3 col-span-2 lg:col-span-1">
            <div className="w-10 h-10 rounded-xl bg-sky-50 text-sky-600 border border-sky-100/80 flex items-center justify-center shrink-0">
              <TrendingUp size={19} />
            </div>
            <div className="min-w-0">
              <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wide leading-tight">LTV Promedio</span>
              <span className="text-xl font-extrabold text-slate-900 tracking-tight mt-0.5 block tabular-nums">{formatPrice(globalMetrics.averageLTV)}</span>
            </div>
          </div>
        </div>
      ) : null}

      {/* MAIN LAYOUT */}
      <div className="w-full">
        {!selectedClient ? (
          <>
            {/* SEARCH, SORTING & FILTERS CONTAINER */}
            <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/80 shadow-2xs space-y-4 mb-5 shrink-0">
              <div className="flex flex-col md:flex-row gap-3 items-center justify-between">
                
                {/* Search Input */}
                <div className="relative w-full md:max-w-md">
                  <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                  <input 
                    type="text"
                    placeholder="Buscar por nombre, teléfono, dirección..."
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    className="w-full pl-10 pr-9 py-2.5 bg-slate-50/80 border border-slate-200/80 focus:bg-white focus:border-blue-500 outline-none rounded-xl text-xs sm:text-sm font-medium placeholder:text-slate-400 transition-colors"
                  />
                  {searchQuery && (
                    <button 
                      onClick={() => setSearchQuery('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 font-extrabold text-xs"
                    >
                      ✕
                    </button>
                  )}
                </div>

                {/* Order selector */}
                <div className="flex items-center gap-2 self-end md:self-auto text-xs font-semibold text-slate-500">
                  <ArrowUpDown size={14} className="text-slate-400" />
                  <span className="text-slate-500">Ordenar por:</span>
                  <select
                    value={orderByField}
                    onChange={e => setOrderByField(e.target.value as any)}
                    className="bg-slate-50 px-3 py-2 border border-slate-200/80 rounded-xl text-slate-800 outline-none cursor-pointer hover:border-slate-300 font-bold text-xs"
                  >
                    <option value="name">Nombre A-Z</option>
                    <option value="spend">Mayor Consumo ({currencySymbol})</option>
                    <option value="orders">Más Pedidos</option>
                    <option value="debt">Mayor Deuda</option>
                    <option value="creditBalance">Mayor Saldo a Favor</option>
                    <option value="date">Registro Reciente</option>
                  </select>
                </div>

              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
                {/* Quick Filters Horizontal list */}
                <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar text-xs">
                  {[
                    { id: 'all', label: 'Todos los Clientes' },
                    { id: 'vip', label: 'VIP' },
                    { id: 'with_credit', label: 'Con Saldo a Favor' },
                    { id: 'debtors', label: 'Con Deuda' },
                    { id: 'frequent', label: 'Frecuentes' },
                    { id: 'new', label: 'Nuevos' }
                  ].map(tab => (
                    <button
                      key={tab.id}
                      onClick={() => setActiveFilter(tab.id as any)}
                      className={`px-3 py-1.5 rounded-lg font-bold border whitespace-nowrap transition-all text-xs cursor-pointer ${
                        activeFilter === tab.id
                          ? 'tab-brand-active border-brand'
                          : 'bg-slate-50 text-slate-600 border-slate-200/80 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <span className="text-xs font-black text-slate-400">
                  {filteredClients.length} {filteredClients.length === 1 ? 'cliente encontrado' : 'clientes encontrados'}
                </span>
              </div>
            </div>

            {/* CLIENTS TABLE */}
            <div className="bg-white rounded-3xl border border-slate-100 shadow-sm overflow-hidden w-full">
              <div className="overflow-x-auto w-full">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/70 text-[10px] font-black uppercase tracking-wider text-slate-400 select-none">
                      <th className="py-4 px-6">Cliente</th>
                      <th className="py-4 px-6">Teléfono</th>
                      <th className="py-4 px-6 text-center">Humor</th>
                      <th className="py-4 px-6 text-center">Pedidos</th>
                      <th className="py-4 px-6 text-right">Consumo Total</th>
                      <th className="py-4 px-6 text-right">Deuda / Saldo a Favor</th>
                      <th className="py-4 px-6 text-center">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredClients.map(client => {
                      const initials = (client.name || 'C').split(' ').map((n: string) => n[0]).slice(0, 2).join('').toUpperCase();
                      const isStarred = isBookmarked(client.id, 'client');
                      return (
                        <tr 
                          key={client.id}
                          onClick={() => {
                            setSelectedClientId(client.id);
                            setIsEditingProfile(false);
                          }}
                          className="hover:bg-slate-50/50 cursor-pointer transition-colors group"
                        >
                          {/* Name and avatar info */}
                          <td className="py-4 px-6">
                            <div className="flex items-center gap-3.5 min-w-0">
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleBookmark({
                                    id: client.id,
                                    type: 'client',
                                    name: client.name || 'Cliente',
                                    details: `Tel: ${client.phone || 'N/A'}`
                                  });
                                }}
                                className={`p-1.5 rounded-lg transition-all shrink-0 ${
                                  isStarred 
                                    ? 'text-amber-500 bg-amber-50' 
                                    : 'text-slate-300 hover:text-amber-400 opacity-40 group-hover:opacity-100 hover:bg-slate-100'
                                }`}
                                title={isStarred ? "Quitar de Marcadores" : "Añadir a Marcadores"}
                              >
                                <Star size={14} className={isStarred ? "fill-amber-400 text-amber-500" : ""} />
                              </button>
                              <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-black text-xs shrink-0 border uppercase tracking-wider ${getAvatarColor(client.name || 'C')}`}>
                                {initials}
                              </div>
                              <div className="min-w-0">
                                <span className="font-extrabold text-slate-900 group-hover:text-black block truncate mb-1">
                                  {client.name}
                                </span>
                                <div className="flex gap-1.5 flex-wrap">
                                  {client.isVIP && (
                                    <span className="text-[8px] font-black bg-amber-100 text-amber-800 border border-amber-200/40 uppercase tracking-widest px-1.5 py-0.2 rounded">
                                      VIP
                                    </span>
                                  )}
                                  {client.isFrequent && !client.isVIP && (
                                    <span className="text-[8px] font-black bg-purple-100 text-purple-800 border border-purple-200/40 uppercase tracking-widest px-1.5 py-0.2 rounded">
                                      Frecuente
                                    </span>
                                  )}
                                  {client.isNew && (
                                    <span className="text-[8px] font-black bg-sky-100 text-sky-800 border border-sky-200/40 uppercase tracking-widest px-1.5 py-0.2 rounded">
                                      Nuevo
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          </td>

                          {/* Phone */}
                          <td className="py-4 px-6 font-bold font-mono text-slate-500 whitespace-nowrap">
                            {client.phone}
                          </td>

                          {/* Humor Sentiment */}
                          <td className="py-4 px-6 text-center whitespace-nowrap">
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-slate-50 border border-slate-100">
                              <span>{client.sentiment === 'happy' ? '😄' : client.sentiment === 'sad' ? '😞' : '😐'}</span>
                              <span className="text-[10px] font-black uppercase tracking-wider text-slate-600">
                                {client.sentiment === 'happy' ? 'Satisfecho' : client.sentiment === 'sad' ? 'Detractor' : 'Neutral'}
                              </span>
                            </span>
                          </td>

                          {/* Pedidos count */}
                          <td className="py-4 px-6 text-center">
                            <span className="inline-block text-[10px] font-black text-slate-600 bg-slate-100 px-2 py-1 rounded-md">
                              {client.totalOrdersCount} ped.
                            </span>
                          </td>

                          {/* Consumo total */}
                          <td className="py-4 px-6 text-right font-black font-mono text-indigo-600 whitespace-nowrap">
                            {formatPrice(client.totalSpend)}
                          </td>

                          {/* Outstanding debt & client abono */}
                          <td className="py-4 px-6 text-right font-black font-mono whitespace-nowrap">
                            <div className="flex flex-col items-end gap-1">
                              {client.debt > 0 && (
                                <span className="text-rose-600 bg-rose-50 border border-rose-100/70 px-2 py-0.5 rounded-lg">
                                  -{formatPrice(client.debt)}
                                </span>
                              )}
                              {client.creditBalance > 0 && (
                                <span className="text-emerald-700 bg-emerald-50 border border-emerald-200/70 px-2 py-0.5 rounded-lg">
                                  +{formatPrice(client.creditBalance)} a favor
                                </span>
                              )}
                              {!client.debt && !(client.creditBalance > 0) && (
                                <span className="text-slate-400 font-normal italic text-[11px]">
                                  Saldado
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Actions */}
                          <td className="py-4 px-6 text-center whitespace-nowrap" onClick={e => e.stopPropagation()}>
                            <div className="flex items-center justify-center gap-2">
                              <button
                                onClick={() => {
                                  setSelectedClientId(client.id);
                                  setIsEditingProfile(false);
                                }}
                                className="px-3 py-1.5 bg-black hover:bg-slate-900 text-white rounded-xl text-[10px] font-black uppercase tracking-widest transition-transform active:scale-95 shadow-sm"
                              >
                                Ver Perfil
                              </button>
                              <button
                                onClick={() => handleDeleteClient(client.id)}
                                className="p-1.5 bg-white border border-slate-200 text-slate-400 hover:text-rose-600 hover:border-rose-200 rounded-xl transition-all shadow-sm"
                                title="Eliminar del CRM"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}

                    {filteredClients.length === 0 && (
                      <tr>
                        <td colSpan={7} className="text-center py-20 px-4 text-slate-400 bg-slate-50/20">
                          <Users className="mx-auto text-slate-300 mb-2.5 animate-pulse" size={36} />
                          <p className="text-sm font-black text-slate-700">No se encontraron clientes</p>
                          <p className="text-xs text-slate-400 mt-1 max-w-xs mx-auto">Prueba ajustando el término de búsqueda o seleccionando otro filtro de relación.</p>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        ) : (
          /* ACTIVE 360° CLIENT PROFILE BOARD (FULL SCREEN DETAILED PROFILE VIEW) */
          <div className="flex-1 flex flex-col min-h-0">
            
            {/* VOLVER HEADER PANEL */}
            <div className="mb-5 flex items-center shrink-0">
              <button 
                onClick={() => setSelectedClientId(null)}
                className="flex items-center gap-2 text-slate-500 hover:text-black font-extrabold text-xs transition-all active:scale-95 group"
              >
                <ChevronLeft size={16} className="text-slate-500 group-hover:-translate-x-0.5 transition-transform" />
                <span className="uppercase tracking-widest text-[10px]">Volver al Directorio de Clientes</span>
              </button>
            </div>

            <motion.div 
              key={selectedClient.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2 }}
              className="flex-1 flex flex-col min-h-0"
            >
              
              {/* BEAUTIFUL PROFILE CARD */}
              <div className="bg-white rounded-[32px] border border-slate-100 shadow-sm p-6 md:p-8 flex flex-col md:flex-row items-center md:items-start justify-between gap-6 md:gap-8 shrink-0 relative overflow-hidden">
                <div className="flex flex-col items-center md:items-start text-center md:text-left space-y-4 flex-1 w-full">
                  <div className="flex flex-col md:flex-row items-center gap-4 md:gap-6">
                    {/* Big Avatar with initials */}
                    <div className={`w-20 h-20 rounded-full flex items-center justify-center font-black text-2xl shadow-sm border-4 border-slate-50 ${getAvatarColor(selectedClient.name || 'C')}`}>
                      {(selectedClient.name || 'C').split(' ').map((n: string) => n[0]).slice(0, 2).join('').toUpperCase()}
                    </div>
                    
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-center md:justify-start gap-2.5">
                        <h2 className="text-2xl font-black text-slate-900 leading-tight tracking-tight">
                          {selectedClient.name}
                        </h2>
                        
                        <div className="flex gap-1 shrink-0">
                          {selectedClient.isVIP && (
                            <span className="bg-amber-100 text-amber-800 text-[9px] font-black px-2.5 py-0.5 rounded-full uppercase tracking-wider border border-amber-200/50">
                              VIP
                            </span>
                          )}
                          {selectedClient.isFrequent && !selectedClient.isVIP && (
                            <span className="bg-purple-100 text-purple-800 text-[9px] font-black px-2.5 py-0.5 rounded-full uppercase tracking-wider border border-purple-200/50">
                              Frecuente
                            </span>
                          )}
                          {selectedClient.isDebtor && (
                            <span className="bg-rose-100 text-rose-800 text-[9px] font-black px-2.5 py-0.5 rounded-full uppercase tracking-wider border border-rose-200/50">
                              Deudor
                            </span>
                          )}
                          {selectedClient.hasCreditBalance && (
                            <span className="bg-emerald-100 text-emerald-800 text-[9px] font-black px-2.5 py-0.5 rounded-full uppercase tracking-wider border border-emerald-200/50">
                              Saldo a Favor
                            </span>
                          )}
                        </div>
                      </div>
                      
                      <p className="text-slate-400 text-xs font-semibold font-mono">
                        {selectedClient.correo || 'Sin correo registrado'}
                      </p>
                    </div>
                  </div>
                  
                  {/* Pill Badges with contact info */}
                  <div className="flex flex-wrap items-center justify-center md:justify-start gap-2 pt-2">
                    <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-100 text-slate-600 px-3 py-1.5 rounded-full text-xs font-bold font-mono shadow-sm">
                      <Phone size={12} className="text-slate-400" />
                      <span>{selectedClient.phone}</span>
                    </div>
                    {selectedClient.cedula && (
                      <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-100 text-slate-600 px-3 py-1.5 rounded-full text-xs font-bold font-mono shadow-sm">
                        <span className="text-[9px] font-black uppercase text-slate-400">CI:</span>
                        <span>{selectedClient.cedula}</span>
                      </div>
                    )}
                    <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-100 text-slate-600 px-3 py-1.5 rounded-full text-xs font-bold font-mono shadow-sm">
                      <Calendar size={12} className="text-slate-400" />
                      <span>Reg: {selectedClient.createdAt ? new Date(selectedClient.createdAt).toLocaleDateString() : 'N/A'}</span>
                    </div>
                    <div className={`flex items-center gap-1.5 border px-3 py-1.5 rounded-full text-xs font-bold shadow-sm ${
                      selectedClient.sentiment === 'happy' 
                        ? 'bg-emerald-50/50 border-emerald-100 text-emerald-700' 
                        : selectedClient.sentiment === 'sad'
                        ? 'bg-rose-50/50 border-rose-100 text-rose-700'
                        : 'bg-amber-50/50 border-amber-100 text-amber-700'
                    }`}>
                      <span>{selectedClient.sentiment === 'happy' ? '😄' : selectedClient.sentiment === 'sad' ? '😞' : '😐'}</span>
                      <span className="text-[10px] uppercase tracking-wider font-black">
                        {selectedClient.sentiment === 'happy' ? 'Satisfecho' : selectedClient.sentiment === 'sad' ? 'Detractor' : 'Neutral'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Sentiment Quick Actions Area */}
                <div className="flex flex-col items-center md:items-end justify-between gap-4 md:self-stretch w-full md:w-auto shrink-0">
                  {/* Interactive Sentiment pills */}
                  <div className="flex bg-slate-50/85 border border-slate-150 rounded-2xl p-1 shadow-inner items-center">
                    <button 
                      onClick={() => updateClientSentiment(selectedClient.id, 'happy')}
                      className={`p-2 rounded-xl transition-all ${
                        selectedClient.sentiment === 'happy' 
                          ? 'bg-white text-emerald-600 shadow-sm' 
                          : 'text-slate-400 hover:text-slate-600'
                      }`}
                      title="Humor: Muy Contento"
                    >
                      <Smile size={18} />
                    </button>
                    <button 
                      onClick={() => updateClientSentiment(selectedClient.id, 'neutral')}
                      className={`p-2 rounded-xl transition-all ${
                        selectedClient.sentiment === 'neutral' 
                          ? 'bg-white text-amber-600 shadow-sm' 
                          : 'text-slate-400 hover:text-slate-500'
                      }`}
                      title="Humor: Neutral"
                    >
                      <Meh size={18} />
                    </button>
                    <button 
                      onClick={() => updateClientSentiment(selectedClient.id, 'sad')}
                      className={`p-2 rounded-xl transition-all ${
                        selectedClient.sentiment === 'sad' 
                          ? 'bg-white text-rose-600 shadow-sm' 
                          : 'text-slate-400 hover:text-rose-500'
                      }`}
                      title="Humor: Insatisfecho"
                    >
                      <Frown size={18} />
                    </button>
                  </div>

                  {/* Edit and Delete buttons */}
                  <div className="flex items-center gap-2.5 w-full md:w-auto justify-center md:justify-end">
                    <button 
                      onClick={() => setIsEditingProfile(!isEditingProfile)}
                      className={`px-4.5 py-3 rounded-2xl font-bold text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2.5 shadow-sm active:scale-[0.98] ${
                        isEditingProfile
                          ? 'bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200/50'
                          : 'bg-black hover:bg-slate-900 text-white'
                      }`}
                    >
                      {isEditingProfile ? (
                        <>
                          <X size={13} />
                          Cancelar Edición
                        </>
                      ) : (
                        <>
                          <Edit size={13} />
                          Editar Datos
                        </>
                      )}
                    </button>

                    <button 
                      onClick={() => handleDeleteClient(selectedClient.id)}
                      className="p-3 bg-white border border-slate-200 text-slate-400 hover:text-rose-600 hover:border-rose-100 rounded-2xl transition-all shadow-sm active:scale-[0.98]"
                      title="Eliminar cliente del CRM"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              </div>

              {/* TWO-COLUMN GRID LAYOUT (BENTO STYLE) */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mt-6 items-start flex-1 min-h-0">
                
                {/* LEFT COLUMN: Metrics & Core Tabs (8 columns) */}
                <div className="lg:col-span-8 space-y-6 flex flex-col min-h-0">
                  
                  {/* BENTO STATS FOR THE CLIENT */}
                  <div className="grid grid-cols-2 gap-4 shrink-0">
                    <div className="bg-white p-5 rounded-[24px] border border-slate-100 shadow-sm flex items-center gap-4">
                      <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                        <Award size={18} />
                      </div>
                      <div className="min-w-0">
                        <span className="text-[9px] uppercase font-bold text-slate-400 block tracking-wider truncate">Valor de Vida (LTV)</span>
                        <span className="text-base font-black text-slate-900 tracking-tight mt-0.5 block">{formatPrice(selectedClient.totalSpend)}</span>
                      </div>
                    </div>

                    <div className="bg-white p-5 rounded-[24px] border border-slate-100 shadow-sm flex items-center gap-4">
                      <div className="w-10 h-10 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
                        <ShoppingBag size={18} />
                      </div>
                      <div className="min-w-0">
                        <span className="text-[9px] uppercase font-bold text-slate-400 block tracking-wider truncate">Pedidos Totales</span>
                        <span className="text-base font-black text-slate-900 tracking-tight mt-0.5 block">{selectedClient.totalOrdersCount} órdenes</span>
                      </div>
                    </div>

                    <div className="bg-white p-5 rounded-[24px] border border-slate-100 shadow-sm flex items-center gap-4">
                      <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                        <TrendingUp size={18} />
                      </div>
                      <div className="min-w-0">
                        <span className="text-[9px] uppercase font-bold text-slate-400 block tracking-wider truncate">Ticket Promedio</span>
                        <span className="text-base font-black text-slate-900 tracking-tight mt-0.5 block">{formatPrice(selectedClient.averageOrderValue)}</span>
                      </div>
                    </div>

                    <div className="bg-white p-5 rounded-[24px] border border-slate-100 shadow-sm flex items-center justify-between gap-2">
                      <div className="flex items-center gap-4 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                          <Coins size={18} />
                        </div>
                        <div className="min-w-0">
                          <span className="text-[9px] uppercase font-bold text-slate-400 block tracking-wider truncate">Saldo por Cobrar</span>
                          <span className={`text-base font-black tracking-tight mt-0.5 block ${selectedClient.debt > 0 ? 'text-rose-600' : 'text-slate-400'}`}>
                            {formatPrice(selectedClient.debt || 0)}
                          </span>
                        </div>
                      </div>
                      {selectedClient.debt > 0 && (
                        <button 
                          onClick={() => openSaldarModal(selectedClient)}
                          className="bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-black text-[9px] uppercase tracking-widest px-2.5 py-1.5 rounded-xl transition-colors border border-emerald-100 shrink-0"
                        >
                          Saldar
                        </button>
                      )}
                    </div>

                    <div className="col-span-2 bg-white p-5 rounded-[24px] border border-emerald-100 shadow-sm flex items-center justify-between gap-4">
                      <div className="flex items-center gap-4 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-100 flex items-center justify-center shrink-0">
                          <Wallet size={18} />
                        </div>
                        <div className="min-w-0">
                          <span className="text-[9px] uppercase font-bold text-slate-400 block tracking-wider truncate">
                            Saldo a Favor Disponible (Abonos CRM)
                          </span>
                          <span className={`text-lg font-black tracking-tight mt-0.5 block ${selectedClient.creditBalance > 0 ? 'text-emerald-700' : 'text-slate-400'}`}>
                            {formatPrice(selectedClient.creditBalance || 0)}
                          </span>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="text-[10px] font-bold text-slate-500 block">
                          {selectedClientAbonos.length} {selectedClientAbonos.length === 1 ? 'movimiento' : 'movimientos'}
                        </span>
                        <span className="text-[10px] font-semibold text-emerald-700 block">
                          Aplicable en Caja o Mesero
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* MAIN TAB PORT CONTAINER */}
                  <div className="bg-white rounded-[32px] border border-slate-100 shadow-sm flex flex-col min-h-0 flex-1">
                    
                    {/* TAB SELECTOR */}
                    <div className="px-6 border-b border-slate-100 flex items-center justify-between shrink-0 bg-slate-50/15 overflow-x-auto">
                      <div className="flex">
                        <button 
                          onClick={() => setActiveProfileTab('history')}
                          className={`py-4 px-4 font-black text-xs uppercase tracking-wider border-b-2 transition-all flex items-center gap-2 whitespace-nowrap ${
                            activeProfileTab === 'history' && !isEditingProfile
                              ? 'border-black text-black'
                              : 'border-transparent text-slate-400 hover:text-slate-600'
                          }`}
                          disabled={isEditingProfile}
                        >
                          <Clock size={13} />
                          Historial de Compras ({selectedClientOrdersWithItems.length})
                        </button>
                        <button 
                          onClick={() => setActiveProfileTab('abonos')}
                          className={`py-4 px-4 font-black text-xs uppercase tracking-wider border-b-2 transition-all flex items-center gap-2 whitespace-nowrap ${
                            activeProfileTab === 'abonos' && !isEditingProfile
                              ? 'border-emerald-700 text-emerald-700'
                              : 'border-transparent text-slate-400 hover:text-slate-600'
                          }`}
                          disabled={isEditingProfile}
                        >
                          <Wallet size={13} />
                          Historial de Abonos ({selectedClientAbonos.length})
                        </button>
                        <button 
                          onClick={() => setActiveProfileTab('details')}
                          className={`py-4 px-4 font-black text-xs uppercase tracking-wider border-b-2 transition-all flex items-center gap-2 whitespace-nowrap ${
                            activeProfileTab === 'details' && !isEditingProfile
                              ? 'border-black text-black'
                              : 'border-transparent text-slate-400 hover:text-slate-600'
                          }`}
                          disabled={isEditingProfile}
                        >
                          <Clipboard size={13} />
                          Detalles y Comentarios
                        </button>
                      </div>

                      {isEditingProfile && (
                        <span className="text-[10px] font-black uppercase tracking-wider text-indigo-600 bg-indigo-50 border border-indigo-100/50 px-2.5 py-1 rounded-lg">
                          Modo Edición Activo
                        </span>
                      )}
                    </div>

                    {/* SCROLLABLE CONTENT BODY */}
                    <div className="flex-1 overflow-y-auto p-6 min-h-0">
                      
                      {isEditingProfile ? (
                        /* PROFILE EDIT MODE INTERFACE */
                        <motion.div 
                          initial={{ opacity: 0, y: 5 }}
                          animate={{ opacity: 1, y: 0 }}
                          className="space-y-4"
                        >
                          <h4 className="font-extrabold text-sm text-slate-900 border-b border-slate-100 pb-2 flex items-center gap-2">
                            <Edit size={14} className="text-indigo-600" />
                            Editar Ficha de Cliente
                          </h4>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div>
                              <label className="block text-[10px] uppercase font-black text-slate-400 mb-1.5">Nombre Completo</label>
                              <input 
                                type="text"
                                required
                                value={editName}
                                onChange={e => setEditName(e.target.value)}
                                className="w-full p-3 bg-slate-50 border border-slate-100 rounded-xl text-xs font-bold focus:border-black outline-none"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] uppercase font-black text-slate-400 mb-1.5">Teléfono / WhatsApp</label>
                              <input 
                                type="text"
                                required
                                value={editPhone}
                                onChange={e => setEditPhone(e.target.value)}
                                className="w-full p-3 bg-slate-50 border border-slate-100 rounded-xl text-xs font-bold font-mono focus:border-black outline-none"
                              />
                            </div>
                          </div>

                          <div>
                            <label className="block text-[10px] uppercase font-black text-slate-400 mb-1.5">Dirección Predeterminada de Entrega</label>
                            <textarea 
                              value={editAddress}
                              onChange={e => setEditAddress(e.target.value)}
                              className="w-full p-3 bg-slate-50 border border-slate-100 rounded-xl text-xs font-semibold focus:border-black outline-none h-20 resize-none"
                              placeholder="Av, Calle, Residencia, Apto, Punto de referencia..."
                            />
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div>
                              <label className="block text-[10px] uppercase font-black text-slate-400 mb-1.5">Cédula / RIF</label>
                              <input 
                                type="text"
                                value={editCedula}
                                onChange={e => setEditCedula(e.target.value)}
                                placeholder="Ej. V-15443221"
                                className="w-full p-3 bg-slate-50 border border-slate-100 rounded-xl text-xs font-bold focus:border-black outline-none"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] uppercase font-black text-slate-400 mb-1.5">Correo Electrónico</label>
                              <input 
                                type="email"
                                value={editCorreo}
                                onChange={e => setEditCorreo(e.target.value)}
                                placeholder="Ej. cliente@gmail.com"
                                className="w-full p-3 bg-slate-50 border border-slate-100 rounded-xl text-xs font-bold focus:border-black outline-none"
                              />
                            </div>
                          </div>

                          <div className="pt-2 flex gap-3">
                            <button
                              onClick={handleUpdateClient}
                              className="px-5 py-3 bg-black hover:bg-slate-900 text-white rounded-xl text-xs font-bold shadow transition-transform active:scale-95 flex items-center gap-2"
                            >
                              <Save size={14} />
                              Guardar Cambios
                            </button>
                            <button
                              onClick={() => setIsEditingProfile(false)}
                              className="px-5 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-all"
                            >
                              Cancelar
                            </button>
                          </div>
                        </motion.div>
                      ) : activeProfileTab === 'history' ? (
                        /* TAB 1: HISTORY TIMELINE */
                        <div className="space-y-6">
                          {selectedClientOrdersWithItems.length === 0 ? (
                            <div className="text-center py-12 px-4 text-slate-400">
                              <ShoppingBag className="mx-auto text-slate-300 mb-2" size={28} />
                              <p className="text-xs font-bold text-slate-700">Sin compras registradas</p>
                              <p className="text-[10px] mt-1 max-w-xs mx-auto">Este cliente no ha cerrado ninguna sesión de mesa ni colocado pedidos delivery en el sistema todavía.</p>
                            </div>
                          ) : (
                            <div className="relative pl-6 border-l-2 border-slate-200 space-y-6">
                              {selectedClientOrdersWithItems.map((session, sIdx) => {
                                const dateObj = new Date(session.startTime);
                                const formattedDate = dateObj.toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });
                                const formattedTime = dateObj.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
                                
                                const isDeliv = session.type === 'delivery' || session.tableId?.startsWith('delivery-');
                                
                                return (
                                  <div key={session.id || sIdx} className="relative">
                                    
                                    {/* Timeline bullet */}
                                    <div className={`absolute -left-[31px] top-1.5 w-4 h-4 rounded-full border-2 border-white flex items-center justify-center shadow-sm ${
                                      session.status === 'active' 
                                        ? 'bg-sky-500 animate-pulse' 
                                        : 'bg-indigo-600'
                                    }`} />

                                    <div className="bg-slate-50/40 hover:bg-slate-50/85 p-5 rounded-2xl border border-slate-100 transition-all space-y-3.5">
                                      
                                      {/* Timeline Item Header */}
                                      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
                                        <div className="flex items-center gap-2 flex-wrap">
                                          <span className="font-extrabold text-xs text-slate-900 bg-white border border-slate-100 px-2.5 py-0.5 rounded-md shadow-sm">
                                            {isDeliv ? `🍔 Delivery #${session.orderNumber || session.id.substring(0, 4)}` : `🍽️ Dine-In ${session.tableName || 'Mesa'}`}
                                          </span>
                                          <span className="text-[10px] font-mono font-bold text-slate-400 flex items-center gap-1">
                                            <Clock size={11} />
                                            {formattedDate} • {formattedTime}
                                          </span>
                                        </div>
                                        
                                        <div className="flex items-center gap-2">
                                          {/* Total session amount */}
                                          <span className="font-bold text-xs text-slate-900 font-mono">
                                            Total: <strong className="text-indigo-600">{formatPrice(session.totalAmount || session.payment?.totalUSD || session.pendingPayment?.totalUSD || (session.items && session.items.length > 0 ? session.items.reduce((sum: number, item: any) => sum + (item.price * item.quantity), 0) : 0))}</strong>
                                          </span>

                                          {/* Session status tag */}
                                          <span className={`text-[8px] font-black uppercase px-2 py-0.5 rounded tracking-widest ${
                                            session.status === 'completed' || session.status === 'closed' || session.paymentStatus === 'validated'
                                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/50'
                                              : 'bg-amber-50 text-amber-700 border border-amber-200/50'
                                          }`}>
                                            {session.status === 'completed' || session.status === 'closed' || session.paymentStatus === 'validated' ? 'Completado' : 'Activo'}
                                          </span>
                                        </div>
                                      </div>

                                      {/* Items list ordered */}
                                      <div className="bg-white p-3 rounded-xl border border-slate-100/80 space-y-2">
                                        <span className="text-[9px] font-black uppercase text-slate-400 block tracking-widest">Platos consumidos</span>
                                        
                                        {session.items && session.items.length > 0 ? (
                                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                                            {session.items.map((item: any, iIdx: number) => (
                                              <div key={item.id || iIdx} className="flex justify-between items-center text-[11px] text-slate-700 font-medium">
                                                <span className="truncate">
                                                  <strong className="text-black font-black mr-1">{item.quantity}x</strong>
                                                  {item.itemName}
                                                </span>
                                                <span className="font-bold font-mono text-slate-400">{formatPrice(item.price * item.quantity)}</span>
                                              </div>
                                            ))}
                                          </div>
                                        ) : (
                                          <span className="text-[10px] text-slate-400 italic">No hay detalles de comanda registrados para esta sesión</span>
                                        )}
                                      </div>

                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      ) : activeProfileTab === 'abonos' ? (
                        /* TAB 2: ABONO LEDGER TIMELINE */
                        <div className="space-y-4">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
                            <div>
                              <h4 className="text-xs font-black uppercase tracking-wider text-slate-900 flex items-center gap-2">
                                <Wallet size={15} className="text-emerald-700" />
                                Movimientos de Saldo a Favor (Abonos)
                              </h4>
                              <p className="text-[11px] text-slate-500 mt-0.5">
                                Excedentes retenidos como abono al cliente y consumos aplicados en pedidos posteriores.
                              </p>
                            </div>
                            <span className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-black shrink-0">
                              Saldo Actual: {formatPrice(selectedClient.creditBalance || 0)}
                            </span>
                          </div>

                          {selectedClientAbonos.length === 0 ? (
                            <div className="text-center py-12 px-4 text-slate-400">
                              <Wallet className="mx-auto text-slate-300 mb-2" size={28} />
                              <p className="text-xs font-bold text-slate-700">Sin movimientos de abono registrados</p>
                              <p className="text-[10px] mt-1 max-w-xs mx-auto">
                                Cuando este cliente deje un vuelto como abono o pague con su saldo a favor en Caja/POS, aparecerá aquí.
                              </p>
                            </div>
                          ) : (
                            <div className="space-y-3">
                              {selectedClientAbonos.map((entry: any) => {
                                const isDeposit = entry.type === 'deposit';
                                const dt = entry.timestamp ? new Date(entry.timestamp) : null;
                                return (
                                  <div
                                    key={entry.id}
                                    className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                                      isDeposit
                                        ? 'bg-emerald-50/40 border-emerald-100'
                                        : 'bg-sky-50/40 border-sky-100'
                                    }`}
                                  >
                                    <div className="flex items-start gap-3 min-w-0">
                                      <div
                                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                                          isDeposit
                                            ? 'bg-emerald-100 text-emerald-700'
                                            : 'bg-sky-100 text-sky-700'
                                        }`}
                                      >
                                        {isDeposit ? <ArrowDownCircle size={17} /> : <ArrowUpCircle size={17} />}
                                      </div>
                                      <div className="min-w-0">
                                        <div className="flex items-center gap-2 flex-wrap">
                                          <span
                                            className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md ${
                                              isDeposit
                                                ? 'bg-emerald-100 text-emerald-800'
                                                : 'bg-sky-100 text-sky-800'
                                            }`}
                                          >
                                            {isDeposit ? 'Abono por Vuelto' : 'Aplicado en Pago'}
                                          </span>
                                          {entry.financeAccountName && (
                                            <span className="text-[10px] font-bold text-slate-600 bg-white border border-slate-200 px-2 py-0.5 rounded-md flex items-center gap-1">
                                              <Building2 size={10} />
                                              {entry.financeAccountName}
                                            </span>
                                          )}
                                          <span className="text-[10px] font-mono text-slate-400">
                                            {dt ? `${dt.toLocaleDateString('es-VE')} · ${dt.toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit' })}` : ''}
                                          </span>
                                        </div>
                                        <p className="text-xs font-bold text-slate-800 mt-1">
                                          {entry.note || (isDeposit ? 'Abono acreditado a cuenta cliente' : 'Consumo de saldo a favor')}
                                        </p>
                                        {entry.registeredBy && (
                                          <p className="text-[10px] text-slate-500 mt-0.5">
                                            Registrado por: {entry.registeredBy}
                                          </p>
                                        )}
                                      </div>
                                    </div>

                                    <div className="text-left sm:text-right shrink-0">
                                      <span
                                        className={`text-sm font-black font-mono block ${
                                          isDeposit ? 'text-emerald-700' : 'text-sky-700'
                                        }`}
                                      >
                                        {isDeposit ? '+' : '-'}{formatPrice(Number(entry.amountUSD || 0))}
                                      </span>
                                      <span className="text-[10px] font-bold text-slate-500 block">
                                        Saldo resultante: {formatPrice(Number(entry.balanceAfterUSD || 0))}
                                      </span>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      ) : (
                        /* TAB 2: METADATA DETAILS & NOTES */
                        <div className="space-y-4">
                          <div className="flex justify-between items-center border-b border-slate-100 pb-3">
                            <div className="flex items-center gap-2">
                              <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                                <MessageCircle size={16} />
                              </div>
                              <span className="text-xs font-black uppercase tracking-wider text-slate-900">Historial de Contacto y Notas Internas</span>
                            </div>
                            
                            {saveSuccessFeedback && (
                              <span className="text-[10px] font-extrabold text-emerald-600 flex items-center gap-1 animate-pulse bg-emerald-50 border border-emerald-100/60 px-2 py-1 rounded-lg">
                                <CheckCircle size={12} />
                                Guardado con éxito
                              </span>
                            )}
                          </div>

                          <p className="text-xs text-slate-500 leading-relaxed">
                            Registra alergias, preferencias alimenticias especiales, instrucciones de despacho o feedback clave de este cliente para que todo el personal pueda verlo al instante.
                          </p>

                          <textarea
                            value={editNotes}
                            onChange={e => setEditNotes(e.target.value)}
                            className="w-full p-4 bg-slate-50 border border-slate-100 focus:border-indigo-500 focus:bg-white rounded-2xl text-xs font-semibold outline-none transition-all h-48 placeholder:text-slate-400 shadow-inner leading-relaxed focus:ring-2 focus:ring-indigo-100"
                            placeholder="Ej: Es alérgico a los camarones. Siempre pide salsa de ajo adicional. El delivery requiere llamar por teléfono antes de llegar para abrir el portón..."
                          />

                          <div className="flex justify-end pt-1">
                            <button
                              onClick={handleSaveNotesOnly}
                              className="bg-black hover:bg-slate-900 text-white font-black text-xs px-6 py-3.5 rounded-xl shadow-md hover:shadow-lg transition-all active:scale-95 flex items-center justify-center gap-2.5 cursor-pointer"
                            >
                              <Save size={15} />
                              Guardar Notas de Seguimiento
                            </button>
                          </div>
                        </div>
                      )}

                    </div>
                  </div>

                </div>

                {/* RIGHT COLUMN: Contact Options & Delivery Address (4 columns) */}
                <div className="lg:col-span-4 space-y-6 shrink-0">
                  
                  {/* Address Card */}
                  <div className="bg-white p-6 rounded-[32px] border border-slate-100 shadow-sm space-y-4">
                    <div className="flex justify-between items-center border-b border-slate-100 pb-3">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-500 flex items-center justify-center">
                          <MapPin size={16} />
                        </div>
                        <span className="text-xs font-black uppercase tracking-wider text-slate-900">Dirección de Despacho</span>
                      </div>
                      {selectedClient.address && (
                        <button
                          onClick={() => copyToClipboard(selectedClient.address, 'address-copy')}
                          className="text-[10px] font-extrabold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 transition-colors bg-indigo-50 px-2 py-1 rounded-lg border border-indigo-100/50"
                        >
                          {copiedId === 'address-copy' ? (
                            <>
                              <Check size={11} className="text-emerald-500" />
                              <span className="text-emerald-500 font-extrabold">¡Copiado!</span>
                            </>
                          ) : (
                            <>
                              <Clipboard size={11} />
                              <span>Copiar</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>

                    {selectedClient.address ? (
                      <div className="p-4 bg-slate-50/80 border border-slate-100 rounded-2xl text-xs font-semibold text-slate-700 flex items-start gap-3 shadow-inner">
                        <MapPin size={16} className="text-indigo-500 shrink-0 mt-0.5" />
                        <p className="leading-relaxed text-slate-600 font-medium">{selectedClient.address}</p>
                      </div>
                    ) : (
                      <div className="p-4 bg-slate-50/50 border border-slate-100/60 rounded-2xl text-xs text-slate-400 italic flex flex-col items-center justify-center text-center py-6 gap-2">
                        <MapPin size={20} className="text-slate-300" />
                        <span>No se ha registrado ninguna dirección predeterminada de delivery.</span>
                      </div>
                    )}
                  </div>

                  {/* WhatsApp quick launcher */}
                  <div className="p-6 bg-emerald-50/40 border border-emerald-100/40 rounded-[32px] shadow-sm space-y-4">
                    <div className="flex items-center gap-2 border-b border-emerald-100/30 pb-3">
                      <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-600 flex items-center justify-center">
                        <MessageCircle size={16} />
                      </div>
                      <span className="text-xs font-black uppercase tracking-wider text-emerald-800 font-bold">Canal de WhatsApp</span>
                    </div>
                    
                    <p className="text-xs font-semibold text-slate-600 leading-relaxed">
                      Envía un mensaje rápido al cliente para coordinar entregas o enviarle promociones directas.
                    </p>

                    <div className="pt-1">
                      <a 
                        href={`https://wa.me/${selectedClient.phone ? selectedClient.phone.replace(/[^0-9]/g, '') : ''}?text=Hola%20${encodeURIComponent(selectedClient.name || '')},%20le%20escribimos%20de%20nuestro%20restaurante%20para...`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs px-5 py-3.5 rounded-xl flex items-center justify-center gap-2.5 shadow-md shadow-emerald-600/15 hover:shadow-lg hover:shadow-emerald-600/20 transition-all hover:scale-[1.01] active:scale-95 cursor-pointer"
                      >
                        <MessageCircle size={15} />
                        Enviar WhatsApp Directo
                        <ExternalLink size={13} />
                      </a>
                    </div>
                  </div>

                </div>

              </div>

            </motion.div>

          </div>
        )}
      </div>
        </>
      )}

      {/* INLINE FULL-SCREEN REGISTRATION VIEW */}
      {isAddingClient && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-5"
        >
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-4 sm:p-5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setIsAddingClient(false)}
                className="flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                <ArrowLeft size={15} />
                <span>Volver a Clientes</span>
              </button>
              <div>
                <h2 className="text-lg font-black text-slate-900">Registrar Ficha en CRM</h2>
                <p className="text-xs text-slate-400">Agrega un nuevo cliente de delivery o salón a la base</p>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs max-w-2xl w-full overflow-hidden">

              {/* Form container */}
              <form onSubmit={handleAddClient} className="p-6 overflow-y-auto space-y-4 flex-1">
                
                <div>
                  <label className="block text-[10px] uppercase font-black text-slate-400 mb-1.5">Nombre Completo *</label>
                  <input 
                    type="text" 
                    required
                    value={cliName}
                    onChange={e => setCliName(e.target.value)}
                    placeholder="Ej. Juan Pérez"
                    className="w-full p-3 bg-slate-50 border border-slate-100 focus:border-black outline-none rounded-xl text-xs font-semibold"
                  />
                </div>

                <div>
                  <label className="block text-[10px] uppercase font-black text-slate-400 mb-1.5">Teléfono / WhatsApp *</label>
                  <input 
                    type="text" 
                    required
                    value={cliPhone}
                    onChange={e => setCliPhone(e.target.value)}
                    placeholder="Ej. +584121234567"
                    className="w-full p-3 bg-slate-50 border border-slate-100 focus:border-black outline-none rounded-xl text-xs font-bold font-mono"
                  />
                </div>

                <div>
                  <label className="block text-[10px] uppercase font-black text-slate-400 mb-1.5">Dirección Predeterminada de Despacho</label>
                  <textarea 
                    value={cliAddress}
                    onChange={e => setCliAddress(e.target.value)}
                    placeholder="Ej. Calle Principal Las Mercedes, Edif Los Caobos, Apto 5B..."
                    className="w-full p-3 bg-slate-50 border border-slate-100 focus:border-black outline-none rounded-xl text-xs font-semibold h-16 resize-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[10px] uppercase font-black text-slate-400 mb-1.5">Cédula / RIF</label>
                    <input 
                      type="text" 
                      value={cliCedula}
                      onChange={e => setCliCedula(e.target.value)}
                      placeholder="Ej. V-15443221"
                      className="w-full p-3 bg-slate-50 border border-slate-100 focus:border-black outline-none rounded-xl text-xs font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase font-black text-slate-400 mb-1.5">Correo Electrónico</label>
                    <input 
                      type="email" 
                      value={cliCorreo}
                      onChange={e => setCliCorreo(e.target.value)}
                      placeholder="Ej. cliente@gmail.com"
                      className="w-full p-3 bg-slate-50 border border-slate-100 focus:border-black outline-none rounded-xl text-xs font-semibold"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] uppercase font-black text-slate-400 mb-1.5">Humor Inicial</label>
                  <select 
                    value={cliSentiment}
                    onChange={e => setCliSentiment(e.target.value as any)}
                    className="w-full p-3 bg-slate-50 border border-slate-100 rounded-xl text-xs font-bold outline-none focus:border-black"
                  >
                    <option value="happy">😄 Muy Satisfecho</option>
                    <option value="neutral">😐 Neutral</option>
                    <option value="sad">😞 Detractor / Insatisfecho</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] uppercase font-black text-slate-400 mb-1.5">Notas del Agente / Comentarios</label>
                  <textarea 
                    value={cliNotes}
                    onChange={e => setCliNotes(e.target.value)}
                    placeholder="Detalles sobre entregas, alergias, platos preferidos..."
                    className="w-full p-3 bg-slate-50 border border-slate-100 focus:border-black outline-none rounded-xl text-xs font-semibold h-16 resize-none"
                  />
                </div>

                {formError && (
                  <div className="p-3.5 bg-rose-50 text-rose-600 text-[10px] font-bold rounded-xl border border-rose-100 flex items-center gap-2">
                    <AlertCircle size={14} />
                    <span>{formError}</span>
                  </div>
                )}

                {/* Submit button */}
                <button 
                  type="submit"
                  className="w-full bg-black hover:bg-slate-900 text-white p-4 rounded-xl text-xs font-bold transition-all shadow-md shadow-black/10 flex items-center justify-center gap-2 pt-3.5"
                >
                  <UserPlus size={16} />
                  Agregar Cliente al CRM
                </button>

              </form>
          </div>
        </motion.div>
      )}

      {isSaldarModalOpen && saldarClient && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-5"
        >
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-4 sm:p-5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setIsSaldarModalOpen(false)}
                className="flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                <ArrowLeft size={15} />
                <span>Volver a Clientes</span>
              </button>
              <div>
                <h2 className="text-lg font-black text-slate-900">Saldar Deuda de Cliente</h2>
                <p className="text-xs text-slate-400">Registra un abono o pago total para la cuenta a crédito</p>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs max-w-xl w-full overflow-hidden">

              {/* Form container */}
              <form onSubmit={handleSaldarDeudaSubmit} className="p-6 space-y-4">
                
                <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100">
                  <div className="text-xs text-slate-500 font-bold uppercase tracking-wider mb-1">Cliente</div>
                  <div className="text-sm font-black text-slate-800">{saldarClient.name}</div>
                  <div className="text-xs text-slate-400 font-mono mt-0.5">{saldarClient.phone || 'Sin Teléfono'}</div>
                  <div className="mt-2.5 pt-2.5 border-t border-slate-200/60 flex justify-between items-center">
                    <span className="text-xs font-semibold text-slate-500">Deuda Pendiente Total:</span>
                    <span className="text-base font-black text-rose-600">{formatPrice(Number(saldarClient.debt || 0))}</span>
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] uppercase font-black text-slate-400 mb-1.5">Monto del Pago ({activeCurrency})</label>
                  <NumericInput 
                    step="0.01"
                    min="0.01"
                    required
                    value={saldarAmount}
                    onChange={e => setSaldarAmount(e.target.value)}
                    placeholder="0.00"
                    className="w-full p-3 bg-slate-50 border border-slate-100 focus:border-black outline-none rounded-xl text-sm font-black text-indigo-600"
                  />
                </div>

                <div>
                  <label className="block text-[10px] uppercase font-black text-slate-400 mb-1.5">Método de Pago Usado</label>
                  <select 
                    value={saldarMethod}
                    onChange={e => {
                      const nextMethod = e.target.value;
                      setSaldarMethod(nextMethod);
                      const nextMeta = enabledSaldarMethods.find((m: any) => m.id === nextMethod) || null;
                      const compat = findAccountsForMethod(financeAccounts, nextMethod, nextMeta);
                      if (compat.length > 0) {
                        setSaldarFinanceAccountId(compat[0].id);
                      }
                    }}
                    className="w-full p-3 bg-slate-50 border border-slate-100 rounded-xl text-xs font-bold outline-none focus:border-black"
                  >
                    {enabledSaldarMethods.map((m: any) => (
                      <option key={m.id} value={m.id}>
                        {m.name || getPaymentMethodDisplayName(m.id)} ({m.currency || activeCurrency})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] uppercase font-black text-slate-400 mb-1.5">
                    Banco / Caja Receptora (Tesorería)
                  </label>
                  <select
                    value={saldarFinanceAccountId}
                    onChange={e => setSaldarFinanceAccountId(e.target.value)}
                    className="w-full p-3 bg-slate-50 border border-slate-100 rounded-xl text-xs font-bold outline-none focus:border-black"
                  >
                    {saldarAccountOptions.map(acc => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name}{acc.bankOrDetail ? ` (${acc.bankOrDetail})` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] uppercase font-black text-slate-400 mb-1.5">
                    Referencia de Pago {selectedSaldarMethodObj?.requiresReference ? '*' : '(Opcional)'}
                  </label>
                  <input 
                    type="text" 
                    value={saldarReference}
                    onChange={e => setSaldarReference(e.target.value)}
                    required={Boolean(selectedSaldarMethodObj?.requiresReference)}
                    placeholder="Ej. Ref #584492"
                    className="w-full p-3 bg-slate-50 border border-slate-100 focus:border-black outline-none rounded-xl text-xs font-semibold"
                  />
                </div>

                {saldarError && (
                  <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-bold text-rose-700 flex items-center gap-2">
                    <AlertCircle size={14} className="shrink-0" />
                    <span>{saldarError}</span>
                  </div>
                )}

                {/* Submit button */}
                <button 
                  type="submit"
                  className="w-full bg-black hover:bg-slate-900 text-white p-4 rounded-xl text-xs font-bold transition-all shadow-md shadow-black/10 flex items-center justify-center gap-2 pt-3.5 mt-2"
                >
                  <Coins size={16} />
                  Confirmar y Registrar Pago
                </button>

              </form>
          </div>
        </motion.div>
      )}

      {deleteConfirmClient && (
        <div
          className="fixed inset-0 z-[130] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !isDeletingClient && setDeleteConfirmClient(null)}
        >
          <div
            className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-md w-full p-6 space-y-4"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-rose-50 text-rose-600 border border-rose-200 flex items-center justify-center shrink-0">
                <Trash2 size={18} />
              </div>
              <div>
                <h4 className="text-base font-black text-slate-900">Eliminar Cliente del CRM</h4>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  ¿Estás seguro de eliminar permanentemente a <strong>{deleteConfirmClient.name}</strong>? Se borrará su ficha del CRM.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isDeletingClient}
                onClick={() => setDeleteConfirmClient(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isDeletingClient}
                onClick={executeDeleteClient}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black cursor-pointer disabled:opacity-50"
              >
                {isDeletingClient ? 'Eliminando...' : 'Sí, Eliminar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {crmToast && (
        <div
          className={`fixed bottom-6 right-6 z-[140] px-4 py-3 rounded-2xl shadow-xl border text-xs font-bold flex items-center gap-2 ${
            crmToast.type === 'error'
              ? 'bg-rose-900 text-white border-rose-700'
              : 'bg-slate-900 text-white border-slate-700'
          }`}
        >
          {crmToast.type === 'error' ? <AlertCircle size={15} className="text-rose-300" /> : <CheckCircle size={15} className="text-emerald-400" />}
          <span>{crmToast.msg}</span>
        </div>
      )}

    </div>
  );
}
