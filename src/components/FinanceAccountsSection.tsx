import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  updateDoc
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useCurrency } from '../context/CurrencyContext';
import { logAction } from '../lib/logger';
import { playClickSound, playCashSound, playSuccessSound, playErrorSound } from '../lib/audio';
import {
  AccountDisplayCurrency,
  AccountTransfer,
  ComputedFinanceAccount,
  FinanceAccount,
  FinanceAccountType,
  PAYMENT_METHOD_DEFINITIONS,
  getPaymentMethodDisplayName
} from '../lib/financeAccounts';
import {
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  ArrowDownLeft,
  Banknote,
  Building2,
  CreditCard,
  Edit3,
  History,
  Landmark,
  Plus,
  Smartphone,
  Trash2,
  Wallet,
  X,
  CheckCircle2,
  AlertCircle
} from 'lucide-react';

interface FinanceAccountsSectionProps {
  computedAccounts: ComputedFinanceAccount[];
  totalLiquidBalance: number;
  unassignedNet: number;
  unassignedCount: number;
  transfers: AccountTransfer[];
  totalReceivables: number;
  receivablesCount: number;
  totalPayables: number;
  payablesCount: number;
  onNavigateTab?: (tab: 'receivables' | 'payable' | 'ledger') => void;
}

const ACCOUNT_TYPE_META: Record<
  FinanceAccountType,
  { label: string; icon: React.ComponentType<{ size?: number; className?: string }>; bg: string; text: string }
> = {
  cash: { label: 'Caja / Efectivo', icon: Banknote, bg: 'bg-emerald-50', text: 'text-emerald-700' },
  bank_ves: { label: 'Banco Nacional (Bs.)', icon: Smartphone, bg: 'bg-sky-50', text: 'text-sky-700' },
  pos: { label: 'Punto de Venta', icon: CreditCard, bg: 'bg-indigo-50', text: 'text-indigo-700' },
  bank_foreign: { label: 'Banco / Divisas', icon: Landmark, bg: 'bg-violet-50', text: 'text-violet-700' },
  wallet: { label: 'Billetera Digital', icon: Wallet, bg: 'bg-amber-50', text: 'text-amber-700' }
};

const QUICK_TRANSFER_NOTES = [
  'Liquidación lote Punto de Venta a Banco',
  'Cambio de Divisas a Bolívares',
  'Compra de Divisas en Efectivo',
  'Depósito a Bóveda / Caja Fuerte',
  'Fondeo de Caja Chica'
];

export default function FinanceAccountsSection({
  computedAccounts,
  totalLiquidBalance,
  unassignedNet,
  unassignedCount,
  transfers,
  totalReceivables,
  receivablesCount,
  totalPayables,
  payablesCount,
  onNavigateTab
}: FinanceAccountsSectionProps) {
  const {
    activeCurrency,
    currencySymbol,
    currentRateBs,
    formatPrice,
    formatBs,
    toBolivares
  } = useCurrency();

  const safeRate = currentRateBs > 0 ? currentRateBs : 1;

  // Transfer Modal state
  const [isTransferOpen, setIsTransferOpen] = useState(false);
  const [fromAccountId, setFromAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [transferAmountInput, setTransferAmountInput] = useState('');
  const [transferInputCurrency, setTransferInputCurrency] = useState<'ACTIVE' | 'VES'>('ACTIVE');
  const [commissionInput, setCommissionInput] = useState('');
  const [transferReference, setTransferReference] = useState('');
  const [transferNote, setTransferNote] = useState('');
  const [isSubmittingTransfer, setIsSubmittingTransfer] = useState(false);

  // Create / Edit Account Modal state
  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<FinanceAccount | null>(null);
  const [accName, setAccName] = useState('');
  const [accType, setAccType] = useState<FinanceAccountType>('bank_ves');
  const [accDisplayCurrency, setAccDisplayCurrency] = useState<AccountDisplayCurrency>('VES');
  const [accInitialBalance, setAccInitialBalance] = useState('0');
  const [accInitialBalanceCurrency, setAccInitialBalanceCurrency] = useState<'ACTIVE' | 'VES'>('ACTIVE');
  const [accDetail, setAccDetail] = useState('');
  const [accLinkedMethods, setAccLinkedMethods] = useState<string[]>([]);
  const [isSavingAccount, setIsSavingAccount] = useState(false);

  // Account Movements Drawer / Modal state
  const [inspectingAccountId, setInspectingAccountId] = useState<string | null>(null);
  const inspectingAccount = computedAccounts.find(a => a.id === inspectingAccountId) || null;

  // Feedback banner
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const showToast = (type: 'success' | 'error', message: string) => {
    setFeedback({ type, message });
    setTimeout(() => setFeedback(null), 4000);
  };

  // Open Transfer Modal
  const openTransferModal = (preselectedFromId?: string) => {
    playClickSound();
    const defaultFrom = preselectedFromId || computedAccounts[0]?.id || '';
    const defaultTo = computedAccounts.find(a => a.id !== defaultFrom)?.id || '';
    const fromAcc = computedAccounts.find(a => a.id === defaultFrom);
    setFromAccountId(defaultFrom);
    setToAccountId(defaultTo);
    setTransferInputCurrency(fromAcc?.displayCurrency === 'VES' ? 'VES' : 'ACTIVE');
    setTransferAmountInput('');
    setCommissionInput('');
    setTransferReference('');
    setTransferNote('');
    setIsTransferOpen(true);
  };

  // Swap origin and destination in Transfer Modal
  const handleSwapAccounts = () => {
    playClickSound();
    const prevFrom = fromAccountId;
    setFromAccountId(toAccountId);
    setToAccountId(prevFrom);
  };

  // Compute transfer amounts in both currencies
  const rawTransferValue = parseFloat(transferAmountInput) || 0;
  const transferAmountActive =
    transferInputCurrency === 'VES' ? rawTransferValue / safeRate : rawTransferValue;
  const transferAmountBs =
    transferInputCurrency === 'VES' ? rawTransferValue : toBolivares(rawTransferValue);

  const rawCommissionValue = parseFloat(commissionInput) || 0;
  const commissionActive =
    transferInputCurrency === 'VES' ? rawCommissionValue / safeRate : rawCommissionValue;

  const fromAccObj = computedAccounts.find(a => a.id === fromAccountId);
  const toAccObj = computedAccounts.find(a => a.id === toAccountId);

  const handleSubmitTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fromAccountId || !toAccountId) {
      showToast('error', 'Selecciona una cuenta de origen y una cuenta de destino.');
      return;
    }
    if (fromAccountId === toAccountId) {
      showToast('error', 'La cuenta de origen y destino no pueden ser la misma.');
      return;
    }
    if (transferAmountActive <= 0) {
      showToast('error', 'Ingresa un monto mayor a cero para transferir.');
      return;
    }
    if (commissionActive < 0 || commissionActive >= transferAmountActive) {
      showToast('error', 'La comisión no puede ser mayor o igual al monto transferido.');
      return;
    }

    setIsSubmittingTransfer(true);
    try {
      const payload = {
        fromAccountId,
        fromAccountName: fromAccObj?.name || 'Cuenta Origen',
        toAccountId,
        toAccountName: toAccObj?.name || 'Cuenta Destino',
        amount: Number(transferAmountActive.toFixed(4)),
        amountBs: Number(transferAmountBs.toFixed(2)),
        commission: Number(commissionActive.toFixed(4)),
        exchangeRateUsed: safeRate,
        currencyAtTransfer: activeCurrency,
        reference: transferReference.trim(),
        note: transferNote.trim() || 'Transferencia interna entre cuentas',
        timestamp: new Date().toISOString()
      };

      await addDoc(collection(db, 'account_transfers'), payload);
      await logAction(
        'finance',
        'Administrador',
        'Transferencia entre cuentas',
        `${payload.fromAccountName} → ${payload.toAccountName}: ${formatPrice(payload.amount)} (${formatBs(payload.amountBs)})${payload.reference ? ` · Ref: ${payload.reference}` : ''}`
      );

      playCashSound();
      setIsTransferOpen(false);
      showToast(
        'success',
        `Transferencia registrada: ${formatPrice(payload.amount)} de ${payload.fromAccountName} a ${payload.toAccountName}.`
      );
    } catch (err) {
      console.error('Error registering account transfer:', err);
      playErrorSound();
      showToast('error', 'Error al registrar la transferencia entre cuentas.');
    } finally {
      setIsSubmittingTransfer(false);
    }
  };

  const handleDeleteTransfer = async (tr: AccountTransfer) => {
    if (
      !confirm(
        `¿Anular y eliminar la transferencia de ${formatPrice(tr.amount)} (${tr.fromAccountName} → ${tr.toAccountName})? Los saldos de ambas cuentas se recalcularán automáticamente.`
      )
    ) {
      return;
    }
    try {
      await deleteDoc(doc(db, 'account_transfers', tr.id));
      await logAction(
        'finance',
        'Administrador',
        'Anuló transferencia entre cuentas',
        `${tr.fromAccountName} → ${tr.toAccountName} (${formatPrice(tr.amount)})`
      );
      playClickSound();
      showToast('success', 'Transferencia anulada y saldos actualizados.');
    } catch (err) {
      console.error('Error deleting transfer:', err);
      playErrorSound();
      showToast('error', 'No se pudo eliminar la transferencia.');
    }
  };

  // Open Create / Edit Account Modal
  const openCreateAccountModal = () => {
    playClickSound();
    setEditingAccount(null);
    setAccName('');
    setAccType('bank_ves');
    setAccDisplayCurrency('VES');
    setAccInitialBalance('0');
    setAccInitialBalanceCurrency('ACTIVE');
    setAccDetail('');
    setAccLinkedMethods([]);
    setIsAccountModalOpen(true);
  };

  const openEditAccountModal = (acc: ComputedFinanceAccount) => {
    playClickSound();
    setEditingAccount(acc);
    setAccName(acc.name);
    setAccType(acc.type);
    setAccDisplayCurrency(acc.displayCurrency || 'ACTIVE');
    setAccInitialBalance(String(Number(acc.initialBalance || 0).toFixed(2)));
    setAccInitialBalanceCurrency('ACTIVE');
    setAccDetail(acc.bankOrDetail || '');
    setAccLinkedMethods(acc.linkedMethods || []);
    setIsAccountModalOpen(true);
  };

  const toggleLinkedMethod = (methodId: string) => {
    setAccLinkedMethods(prev =>
      prev.includes(methodId) ? prev.filter(m => m !== methodId) : [...prev, methodId]
    );
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accName.trim()) {
      showToast('error', 'Ingresa un nombre para la cuenta.');
      return;
    }

    const rawInitial = parseFloat(accInitialBalance) || 0;
    const initialInActive =
      accInitialBalanceCurrency === 'VES' ? rawInitial / safeRate : rawInitial;

    setIsSavingAccount(true);
    try {
      const payload = {
        name: accName.trim(),
        type: accType,
        displayCurrency: accDisplayCurrency,
        linkedMethods: accLinkedMethods,
        initialBalance: Number(initialInActive.toFixed(4)),
        bankOrDetail: accDetail.trim(),
        isActive: true
      };

      if (editingAccount) {
        await updateDoc(doc(db, 'finance_accounts', editingAccount.id), payload);
        await logAction('finance', 'Administrador', 'Actualizó cuenta financiera', `${payload.name}`);
        showToast('success', `Cuenta "${payload.name}" actualizada.`);
      } else {
        await addDoc(collection(db, 'finance_accounts'), {
          ...payload,
          createdAt: new Date().toISOString()
        });
        await logAction('finance', 'Administrador', 'Creó cuenta financiera', `${payload.name}`);
        showToast('success', `Cuenta "${payload.name}" creada correctamente.`);
      }

      playSuccessSound();
      setIsAccountModalOpen(false);
    } catch (err) {
      console.error('Error saving finance account:', err);
      playErrorSound();
      showToast('error', 'Error al guardar la cuenta.');
    } finally {
      setIsSavingAccount(false);
    }
  };

  const handleDeleteAccount = async (acc: ComputedFinanceAccount) => {
    if (
      !confirm(
        `¿Eliminar la cuenta "${acc.name}"? Los cobros y gastos históricos en el libro diario no se borrarán.`
      )
    ) {
      return;
    }
    try {
      await deleteDoc(doc(db, 'finance_accounts', acc.id));
      await logAction('finance', 'Administrador', 'Eliminó cuenta financiera', acc.name);
      playClickSound();
      showToast('success', `Cuenta "${acc.name}" eliminada.`);
    } catch (err) {
      console.error('Error deleting finance account:', err);
      playErrorSound();
      showToast('error', 'Error al eliminar la cuenta.');
    }
  };

  const totalVesAccountsActive = computedAccounts
    .filter(a => a.displayCurrency === 'VES')
    .reduce((sum, a) => sum + a.realBalance, 0);

  const totalForeignAccountsActive = computedAccounts
    .filter(a => a.displayCurrency === 'ACTIVE')
    .reduce((sum, a) => sum + a.realBalance, 0);

  return (
    <div className="space-y-6">
      {/* Inline Feedback Toast */}
      <AnimatePresence>
        {feedback && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className={`px-4 py-3 rounded-2xl border text-xs font-bold flex items-center justify-between gap-3 ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            <div className="flex items-center gap-2">
              {feedback.type === 'success' ? (
                <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle size={16} className="text-rose-600 shrink-0" />
              )}
              <span>{feedback.message}</span>
            </div>
            <button onClick={() => setFeedback(null)} className="opacity-60 hover:opacity-100 cursor-pointer">
              <X size={14} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Treasury Header & Primary Actions */}
      <div className="bg-slate-900 text-white p-6 sm:p-8 rounded-[32px] border border-slate-800 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div>
            <div className="text-xs font-semibold text-slate-400 mb-1">
              Tesorería · Cuentas asociadas a métodos de pago
            </div>
            <h3 className="text-2xl font-black tracking-tight text-white">
              Cuentas, Bancos y Bóvedas Reales
            </h3>
            <p className="text-xs text-slate-300 mt-1 max-w-2xl">
              Saldo disponible real por cuenta, sincronizado automáticamente con cada método de pago en Caja, Finanzas y transferencias internas.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              onClick={openCreateAccountModal}
              className="flex items-center gap-2 px-4 h-11 bg-white/10 hover:bg-white/15 text-white border border-white/15 rounded-xl font-bold text-xs transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus size={15} />
              <span>Nueva Cuenta</span>
            </button>
            <button
              onClick={() => openTransferModal()}
              disabled={computedAccounts.length < 2}
              className="flex items-center gap-2 px-5 h-11 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-xl font-black text-xs transition-colors cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ArrowLeftRight size={15} />
              <span>Transferir entre Cuentas</span>
            </button>
          </div>
        </div>

        {/* Consolidated Liquid Balance Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-5 border-t border-white/10">
          <div>
            <span className="text-[11px] font-semibold text-slate-400 block">
              Disponibilidad Real Total ({computedAccounts.length} cuentas)
            </span>
            <div className="text-2xl sm:text-3xl font-black font-mono tabular-nums text-emerald-400 mt-1">
              {formatPrice(totalLiquidBalance)}
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-300 mt-0.5 block">
              {formatBs(toBolivares(totalLiquidBalance))} · Tasa {activeCurrency}: Bs. {safeRate.toFixed(2)}
            </span>
          </div>

          <div>
            <span className="text-[11px] font-semibold text-slate-400 block">
              Cuentas en Divisas ({activeCurrency})
            </span>
            <div className="text-xl font-black font-mono tabular-nums text-white mt-1">
              {formatPrice(totalForeignAccountsActive)}
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-400 mt-0.5 block">
              Equiv. {formatBs(toBolivares(totalForeignAccountsActive))}
            </span>
          </div>

          <div>
            <span className="text-[11px] font-semibold text-slate-400 block">
              Cuentas en Bolívares (VES)
            </span>
            <div className="text-xl font-black font-mono tabular-nums text-white mt-1">
              {formatBs(toBolivares(totalVesAccountsActive))}
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-400 mt-0.5 block">
              Equiv. {formatPrice(totalVesAccountsActive)}
            </span>
          </div>
        </div>
      </div>

      {/* Unassigned Payment Methods Warning (if any entry uses a method without an account) */}
      {unassignedCount > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-start gap-2.5 text-amber-950">
            <AlertCircle size={16} className="text-amber-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold block">
                Hay {unassignedCount} movimiento(s) por {formatPrice(unassignedNet)} con un método de pago sin cuenta asociada.
              </span>
              <span className="text-amber-800">
                Edita una cuenta existente o crea una nueva y vincula ese método de pago para incluirlo en tu tesorería.
              </span>
            </div>
          </div>
          <button
            onClick={openCreateAccountModal}
            className="px-3.5 py-2 bg-amber-900 text-white rounded-xl font-bold text-xs shrink-0 cursor-pointer hover:bg-amber-950"
          >
            Vincular Cuenta
          </button>
        </div>
      )}

      {/* Accounts Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        {computedAccounts.map(acc => {
          const meta = ACCOUNT_TYPE_META[acc.type] || ACCOUNT_TYPE_META.cash;
          const Icon = meta.icon;
          const isVesPrimary = acc.displayCurrency === 'VES';
          const isNegative = acc.realBalance < 0;

          return (
            <div
              key={acc.id}
              className="bg-white rounded-[28px] border border-slate-200/90 p-6 flex flex-col justify-between gap-5 hover:border-slate-300 transition-colors"
            >
              {/* Top Row: Name + Actions */}
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`w-11 h-11 rounded-2xl ${meta.bg} ${meta.text} flex items-center justify-center shrink-0`}>
                      <Icon size={20} />
                    </div>
                    <div className="min-w-0">
                      <h4 className="font-black text-sm text-slate-900 truncate">{acc.name}</h4>
                      <p className="text-[11px] text-slate-500 truncate">
                        {acc.bankOrDetail || meta.label}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => openEditAccountModal(acc)}
                      title="Editar cuenta / Saldo inicial"
                      className="p-2 text-slate-400 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
                    >
                      <Edit3 size={14} />
                    </button>
                    {computedAccounts.length > 1 && (
                      <button
                        onClick={() => handleDeleteAccount(acc)}
                        title="Eliminar cuenta"
                        className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors cursor-pointer"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>

                {/* Real Balance Display */}
                <div className="pt-1">
                  <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1">
                    <span>Saldo Real Disponible</span>
                    <span className="font-mono font-semibold">
                      {isVesPrimary ? 'VES (Bs.)' : `${activeCurrency} (${currencySymbol})`}
                    </span>
                  </div>
                  <div
                    className={`text-2xl font-black font-mono tabular-nums tracking-tight ${
                      isNegative ? 'text-rose-600' : 'text-slate-950'
                    }`}
                  >
                    {isVesPrimary
                      ? formatBs(toBolivares(acc.realBalance))
                      : formatPrice(acc.realBalance)}
                  </div>
                  <div className="text-xs font-mono tabular-nums text-slate-500 mt-0.5">
                    Equiv.{' '}
                    {isVesPrimary
                      ? formatPrice(acc.realBalance)
                      : formatBs(toBolivares(acc.realBalance))}
                  </div>
                </div>

                {/* Linked Methods + Compact Breakdown */}
                <div className="pt-3 border-t border-slate-100 space-y-2 text-[11px]">
                  <div className="flex items-center justify-between text-slate-500">
                    <span>Métodos asociados</span>
                    <span className="font-semibold text-slate-700 text-right truncate max-w-[190px]">
                      {acc.linkedMethods && acc.linkedMethods.length > 0
                        ? acc.linkedMethods.map(getPaymentMethodDisplayName).join(' · ')
                        : 'Solo transferencias / Bóveda'}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-1 text-[11px] font-mono tabular-nums">
                    <div>
                      <span className="text-[10px] font-sans text-slate-400 block">Inicial</span>
                      <span className="font-bold text-slate-700">{formatPrice(acc.initialBalance || 0)}</span>
                    </div>
                    <div>
                      <span className="text-[10px] font-sans text-slate-400 block">Entradas</span>
                      <span className="font-bold text-emerald-700">
                        +{formatPrice(acc.totalIncomes + acc.totalTransfersIn)}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-[10px] font-sans text-slate-400 block">Salidas</span>
                      <span className="font-bold text-rose-600">
                        -{formatPrice(acc.totalExpenses + acc.totalTransfersOut)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Card Actions */}
              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100">
                <button
                  onClick={() => openTransferModal(acc.id)}
                  disabled={computedAccounts.length < 2}
                  className="py-2.5 px-3 bg-slate-950 hover:bg-slate-800 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40"
                >
                  <ArrowLeftRight size={13} />
                  <span>Transferir</span>
                </button>
                <button
                  onClick={() => {
                    playClickSound();
                    setInspectingAccountId(acc.id);
                  }}
                  className="py-2.5 px-3 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <History size={13} />
                  <span>Movimientos ({acc.movementCount})</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Non-Liquid Position Strip (CxC & CxP separated clearly from liquid cash) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200/90 p-5 flex items-center justify-between gap-4">
          <div>
            <div className="text-xs font-semibold text-slate-500">
              Por Cobrar a Clientes (CxC · No líquido)
            </div>
            <div className="text-xl font-black font-mono tabular-nums text-slate-900 mt-1">
              {formatPrice(totalReceivables)}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {receivablesCount} cliente(s) con saldo · {formatBs(toBolivares(totalReceivables))}
            </div>
          </div>
          {onNavigateTab && (
            <button
              onClick={() => onNavigateTab('receivables')}
              className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              Ver CxC
            </button>
          )}
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 p-5 flex items-center justify-between gap-4">
          <div>
            <div className="text-xs font-semibold text-slate-500">
              Por Pagar a Proveedores (CxP · Pasivo)
            </div>
            <div className="text-xl font-black font-mono tabular-nums text-rose-600 mt-1">
              {formatPrice(totalPayables)}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {payablesCount} factura(s) pendientes · {formatBs(toBolivares(totalPayables))}
            </div>
          </div>
          {onNavigateTab && (
            <button
              onClick={() => onNavigateTab('payable')}
              className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              Ver CxP
            </button>
          )}
        </div>
      </div>

      {/* Transfers History Table */}
      <div className="bg-white rounded-[28px] border border-slate-200/90 p-6 sm:p-7 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div>
            <h4 className="font-black text-base text-slate-900">
              Historial de Transferencias entre Cuentas
            </h4>
            <p className="text-xs text-slate-500 mt-0.5">
              Movimientos internos de tesorería (no alteran tus ventas ni gastos en el Estado de Resultados).
            </p>
          </div>
          <span className="text-xs font-mono font-semibold text-slate-500">
            {transfers.length} registro(s)
          </span>
        </div>

        {transfers.length === 0 ? (
          <div className="py-12 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-200 space-y-3">
            <ArrowLeftRight size={28} className="mx-auto text-slate-400" />
            <div>
              <p className="text-sm font-bold text-slate-700">
                Aún no hay transferencias internas registradas
              </p>
              <p className="text-xs text-slate-500 mt-0.5 max-w-md mx-auto">
                Usa "Transferir entre Cuentas" cuando liquides el Punto de Venta al banco, cambies divisas a bolívares o guardes efectivo en bóveda.
              </p>
            </div>
            <button
              onClick={() => openTransferModal()}
              disabled={computedAccounts.length < 2}
              className="px-4 py-2.5 bg-slate-950 hover:bg-slate-800 text-white rounded-xl font-bold text-xs cursor-pointer disabled:opacity-40"
            >
              Registrar Primera Transferencia
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-100 text-[11px] font-bold text-slate-400">
                  <th className="pb-3 pr-4">Fecha</th>
                  <th className="pb-3 pr-4">Origen → Destino</th>
                  <th className="pb-3 pr-4">Concepto / Ref</th>
                  <th className="pb-3 pr-4 text-right">Monto ({activeCurrency})</th>
                  <th className="pb-3 pr-4 text-right">Equivalente Bs.</th>
                  <th className="pb-3 text-right">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {transfers.map(tr => (
                  <tr key={tr.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3.5 pr-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {new Date(tr.timestamp).toLocaleString([], {
                        dateStyle: 'short',
                        timeStyle: 'short'
                      })}
                    </td>
                    <td className="py-3.5 pr-4">
                      <div className="flex items-center gap-2 font-bold text-slate-900 flex-wrap">
                        <span>{tr.fromAccountName}</span>
                        <ArrowRight size={13} className="text-slate-400 shrink-0" />
                        <span className="text-emerald-700">{tr.toAccountName}</span>
                      </div>
                      {tr.commission > 0 && (
                        <span className="text-[11px] text-amber-700 font-mono block mt-0.5">
                          Comisión descontada: {formatPrice(tr.commission)}
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 pr-4">
                      <div className="font-semibold text-slate-800">{tr.note || 'Transferencia interna'}</div>
                      {tr.reference && (
                        <div className="text-[11px] font-mono text-slate-400">Ref: {tr.reference}</div>
                      )}
                    </td>
                    <td className="py-3.5 pr-4 text-right font-mono tabular-nums font-black text-slate-900 whitespace-nowrap">
                      {formatPrice(tr.amount)}
                    </td>
                    <td className="py-3.5 pr-4 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {formatBs(tr.amountBs || toBolivares(tr.amount))}
                    </td>
                    <td className="py-3.5 text-right">
                      <button
                        onClick={() => handleDeleteTransfer(tr)}
                        title="Anular transferencia"
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* MODAL 1: TRANSFER BETWEEN ACCOUNTS */}
      <AnimatePresence>
        {isTransferOpen && (
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs z-50 flex items-center justify-center p-4 overflow-y-auto"
            onClick={() => setIsTransferOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.16 }}
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-[28px] max-w-lg w-full p-6 sm:p-7 shadow-2xl border border-slate-200 space-y-5 my-auto"
            >
              <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <h3 className="text-lg font-black text-slate-950">
                    Transferir entre Cuentas
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Mueve fondos entre cajas, bancos o billeteras sin duplicar ventas ni gastos.
                  </p>
                </div>
                <button
                  onClick={() => setIsTransferOpen(false)}
                  className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleSubmitTransfer} className="space-y-4">
                {/* Origin & Destination Selectors with Swap */}
                <div className="space-y-3">
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">
                      Cuenta de Origen (Sale dinero)
                    </label>
                    <select
                      value={fromAccountId}
                      onChange={e => setFromAccountId(e.target.value)}
                      required
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none focus:border-slate-900 cursor-pointer"
                    >
                      {computedAccounts.map(acc => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name} — Disp: {acc.displayCurrency === 'VES' ? formatBs(toBolivares(acc.realBalance)) : formatPrice(acc.realBalance)} ({formatPrice(acc.realBalance)})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex justify-center">
                    <button
                      type="button"
                      onClick={handleSwapAccounts}
                      className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <ArrowLeftRight size={13} />
                      <span>Intercambiar Origen / Destino</span>
                    </button>
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">
                      Cuenta de Destino (Entra dinero)
                    </label>
                    <select
                      value={toAccountId}
                      onChange={e => setToAccountId(e.target.value)}
                      required
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none focus:border-slate-900 cursor-pointer"
                    >
                      {computedAccounts.map(acc => (
                        <option key={acc.id} value={acc.id} disabled={acc.id === fromAccountId}>
                          {acc.name} — Saldo: {acc.displayCurrency === 'VES' ? formatBs(toBolivares(acc.realBalance)) : formatPrice(acc.realBalance)} ({formatPrice(acc.realBalance)})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Amount + Currency Toggle */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-700">Monto a Transferir</label>
                    <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
                      <button
                        type="button"
                        onClick={() => setTransferInputCurrency('ACTIVE')}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer transition-colors ${
                          transferInputCurrency === 'ACTIVE'
                            ? 'bg-white text-slate-950 shadow-xs'
                            : 'text-slate-500 hover:text-slate-900'
                        }`}
                      >
                        {activeCurrency} ({currencySymbol})
                      </button>
                      <button
                        type="button"
                        onClick={() => setTransferInputCurrency('VES')}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer transition-colors ${
                          transferInputCurrency === 'VES'
                            ? 'bg-white text-slate-950 shadow-xs'
                            : 'text-slate-500 hover:text-slate-900'
                        }`}
                      >
                        Bolívares (Bs.)
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 font-mono">
                        {transferInputCurrency === 'VES' ? 'Bs.' : currencySymbol}
                      </span>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        required
                        value={transferAmountInput}
                        onChange={e => setTransferAmountInput(e.target.value)}
                        placeholder="0.00"
                        className="w-full pl-9 pr-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-black font-mono tabular-nums text-slate-900 outline-none focus:border-slate-900"
                      />
                    </div>
                    <div className="px-3 py-2.5 bg-slate-100 rounded-xl flex flex-col justify-center">
                      <span className="text-[10px] text-slate-500 font-semibold">
                        Equivalente a tasa Bs. {safeRate.toFixed(2)}
                      </span>
                      <span className="text-xs font-black font-mono tabular-nums text-slate-800">
                        {transferInputCurrency === 'VES'
                          ? formatPrice(transferAmountActive)
                          : formatBs(transferAmountBs)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Optional Commission & Reference */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">
                      Comisión / Diferencial (opcional)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={commissionInput}
                      onChange={e => setCommissionInput(e.target.value)}
                      placeholder="0.00"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold font-mono tabular-nums outline-none focus:border-slate-900"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">
                      Nro. Referencia (opcional)
                    </label>
                    <input
                      type="text"
                      value={transferReference}
                      onChange={e => setTransferReference(e.target.value)}
                      placeholder="Ej. 00491823"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold font-mono outline-none focus:border-slate-900"
                    />
                  </div>
                </div>

                {/* Note + Quick Presets */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 block">Concepto / Motivo</label>
                  <input
                    type="text"
                    value={transferNote}
                    onChange={e => setTransferNote(e.target.value)}
                    placeholder="Ej. Liquidación de lote punto de venta a Banesco"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:border-slate-900"
                  />
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {QUICK_TRANSFER_NOTES.map(preset => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setTransferNote(preset)}
                        className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Live Impact Preview */}
                {fromAccObj && toAccObj && transferAmountActive > 0 && (
                  <div className="p-4 bg-slate-900 text-white rounded-2xl text-xs space-y-2">
                    <div className="text-[11px] font-semibold text-slate-400">
                      Vista previa del saldo luego de transferir
                    </div>
                    <div className="flex items-center justify-between font-mono tabular-nums">
                      <span className="text-slate-300 truncate pr-2">{fromAccObj.name}</span>
                      <span className="font-bold text-rose-400 whitespace-nowrap">
                        {formatPrice(fromAccObj.realBalance)} → {formatPrice(fromAccObj.realBalance - transferAmountActive)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between font-mono tabular-nums">
                      <span className="text-slate-300 truncate pr-2">{toAccObj.name}</span>
                      <span className="font-bold text-emerald-400 whitespace-nowrap">
                        {formatPrice(toAccObj.realBalance)} → {formatPrice(toAccObj.realBalance + Math.max(0, transferAmountActive - commissionActive))}
                      </span>
                    </div>
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setIsTransferOpen(false)}
                    className="px-4 py-2.5 text-xs font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingTransfer}
                    className="px-5 py-2.5 bg-slate-950 hover:bg-slate-800 text-white rounded-xl text-xs font-black flex items-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <ArrowLeftRight size={14} />
                    <span>{isSubmittingTransfer ? 'Transfiriendo...' : 'Confirmar Transferencia'}</span>
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* MODAL 2: CREATE / EDIT ACCOUNT */}
      <AnimatePresence>
        {isAccountModalOpen && (
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs z-50 flex items-center justify-center p-4 overflow-y-auto"
            onClick={() => setIsAccountModalOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.16 }}
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-[28px] max-w-lg w-full p-6 sm:p-7 shadow-2xl border border-slate-200 space-y-5 my-auto"
            >
              <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <h3 className="text-lg font-black text-slate-950">
                    {editingAccount ? 'Editar Cuenta de Tesorería' : 'Nueva Cuenta de Tesorería'}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Asocia uno o varios métodos de pago para acumular cobros automáticamente, o déjala libre como bóveda/banco receptor.
                  </p>
                </div>
                <button
                  onClick={() => setIsAccountModalOpen(false)}
                  className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleSaveAccount} className="space-y-4">
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Nombre de la Cuenta *
                  </label>
                  <input
                    type="text"
                    required
                    value={accName}
                    onChange={e => setAccName(e.target.value)}
                    placeholder="Ej. Banesco Pago Móvil, Caja Fuerte, Binance USDT..."
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none focus:border-slate-900"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">Tipo de Cuenta</label>
                    <select
                      value={accType}
                      onChange={e => {
                        const t = e.target.value as FinanceAccountType;
                        setAccType(t);
                        if (t === 'bank_ves' || t === 'pos') setAccDisplayCurrency('VES');
                        else setAccDisplayCurrency('ACTIVE');
                      }}
                      className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-slate-900 cursor-pointer"
                    >
                      <option value="cash">Caja / Efectivo físico</option>
                      <option value="bank_ves">Banco Nacional (Bs.)</option>
                      <option value="pos">Punto de Venta</option>
                      <option value="bank_foreign">Banco Internacional / Divisas</option>
                      <option value="wallet">Billetera Digital (Binance, PayPal)</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">
                      Visualización Principal
                    </label>
                    <select
                      value={accDisplayCurrency}
                      onChange={e => setAccDisplayCurrency(e.target.value as AccountDisplayCurrency)}
                      className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-slate-900 cursor-pointer"
                    >
                      <option value="ACTIVE">Moneda Activa ({activeCurrency} {currencySymbol})</option>
                      <option value="VES">Bolívares (Bs.)</option>
                    </select>
                  </div>
                </div>

                {/* Initial Balance */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-700">
                      Saldo Inicial / Arqueo Base
                    </label>
                    <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
                      <button
                        type="button"
                        onClick={() => setAccInitialBalanceCurrency('ACTIVE')}
                        className={`px-2 py-0.5 rounded-md text-[11px] font-bold cursor-pointer ${
                          accInitialBalanceCurrency === 'ACTIVE'
                            ? 'bg-white text-slate-950 shadow-xs'
                            : 'text-slate-500'
                        }`}
                      >
                        {activeCurrency}
                      </button>
                      <button
                        type="button"
                        onClick={() => setAccInitialBalanceCurrency('VES')}
                        className={`px-2 py-0.5 rounded-md text-[11px] font-bold cursor-pointer ${
                          accInitialBalanceCurrency === 'VES'
                            ? 'bg-white text-slate-950 shadow-xs'
                            : 'text-slate-500'
                        }`}
                      >
                        Bs.
                      </button>
                    </div>
                  </div>
                  <input
                    type="number"
                    step="0.01"
                    value={accInitialBalance}
                    onChange={e => setAccInitialBalance(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-black font-mono tabular-nums text-slate-900 outline-none focus:border-slate-900"
                  />
                  <p className="text-[11px] text-slate-400">
                    Dinero con el que arranca esta cuenta antes de sumar ventas, egresos y transferencias.
                  </p>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Detalle / Banco / Titular (opcional)
                  </label>
                  <input
                    type="text"
                    value={accDetail}
                    onChange={e => setAccDetail(e.target.value)}
                    placeholder="Ej. Banesco · 0412-1234567 · J-50012345"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 outline-none focus:border-slate-900"
                  />
                </div>

                {/* Linked Payment Methods */}
                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-700 block">
                    Métodos de Pago Asociados (auto-registro desde Caja)
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {PAYMENT_METHOD_DEFINITIONS.map(def => {
                      const isSelected = accLinkedMethods.includes(def.id);
                      return (
                        <button
                          key={def.id}
                          type="button"
                          onClick={() => toggleLinkedMethod(def.id)}
                          className={`px-3 py-2 rounded-xl border text-left text-xs font-bold transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-slate-950 text-white border-slate-950'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {def.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setIsAccountModalOpen(false)}
                    className="px-4 py-2.5 text-xs font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingAccount}
                    className="px-5 py-2.5 bg-slate-950 hover:bg-slate-800 text-white rounded-xl text-xs font-black cursor-pointer disabled:opacity-50"
                  >
                    {isSavingAccount
                      ? 'Guardando...'
                      : editingAccount
                      ? 'Guardar Cambios'
                      : 'Crear Cuenta'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* MODAL 3: ACCOUNT MOVEMENTS LEDGER */}
      <AnimatePresence>
        {inspectingAccount && (
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs z-50 flex items-center justify-center p-4 overflow-y-auto"
            onClick={() => setInspectingAccountId(null)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.16 }}
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-[28px] max-w-2xl w-full p-6 sm:p-7 shadow-2xl border border-slate-200 space-y-5 max-h-[88vh] flex flex-col"
            >
              <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4 shrink-0">
                <div>
                  <div className="text-xs font-semibold text-slate-500">
                    Extracto de Cuenta · {inspectingAccount.bankOrDetail || ACCOUNT_TYPE_META[inspectingAccount.type]?.label}
                  </div>
                  <h3 className="text-xl font-black text-slate-950 mt-0.5">
                    {inspectingAccount.name}
                  </h3>
                  <div className="flex items-baseline gap-3 mt-2 font-mono tabular-nums">
                    <span className="text-xl font-black text-emerald-700">
                      {inspectingAccount.displayCurrency === 'VES'
                        ? formatBs(toBolivares(inspectingAccount.realBalance))
                        : formatPrice(inspectingAccount.realBalance)}
                    </span>
                    <span className="text-xs text-slate-500">
                      (
                      {inspectingAccount.displayCurrency === 'VES'
                        ? formatPrice(inspectingAccount.realBalance)
                        : formatBs(toBolivares(inspectingAccount.realBalance))}
                      )
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => {
                      const id = inspectingAccount.id;
                      setInspectingAccountId(null);
                      openTransferModal(id);
                    }}
                    disabled={computedAccounts.length < 2}
                    className="px-3.5 py-2 bg-slate-950 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                  >
                    <ArrowLeftRight size={13} />
                    <span>Transferir</span>
                  </button>
                  <button
                    onClick={() => setInspectingAccountId(null)}
                    className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl cursor-pointer"
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>

              <div className="overflow-y-auto flex-1 pr-1">
                {inspectingAccount.movements.length === 0 ? (
                  <div className="py-12 text-center text-xs text-slate-500">
                    Esta cuenta todavía no registra movimientos (saldo actual = saldo inicial de{' '}
                    {formatPrice(inspectingAccount.initialBalance || 0)}).
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {inspectingAccount.movements.map(mv => {
                      const isPositive = mv.amount >= 0;
                      const isTransfer = mv.kind === 'transfer_in' || mv.kind === 'transfer_out';
                      return (
                        <div
                          key={mv.id}
                          className="py-3 flex items-center justify-between gap-4 text-xs"
                        >
                          <div className="flex items-start gap-3 min-w-0">
                            <div
                              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                                isTransfer
                                  ? 'bg-indigo-50 text-indigo-600'
                                  : isPositive
                                  ? 'bg-emerald-50 text-emerald-600'
                                  : 'bg-rose-50 text-rose-600'
                              }`}
                            >
                              {isTransfer ? (
                                <ArrowLeftRight size={14} />
                              ) : isPositive ? (
                                <ArrowDownLeft size={14} />
                              ) : (
                                <ArrowUpRight size={14} />
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900 truncate">
                                {mv.description}
                              </div>
                              <div className="text-[11px] text-slate-500 flex items-center gap-1.5 flex-wrap">
                                <span>{mv.category}</span>
                                <span>·</span>
                                <span className="font-mono">
                                  {new Date(mv.timestamp).toLocaleString([], {
                                    dateStyle: 'short',
                                    timeStyle: 'short'
                                  })}
                                </span>
                                {mv.reference && (
                                  <>
                                    <span>·</span>
                                    <span className="font-mono">Ref: {mv.reference}</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="text-right font-mono tabular-nums shrink-0">
                            <div
                              className={`font-black ${
                                isPositive ? 'text-emerald-700' : 'text-rose-600'
                              }`}
                            >
                              {isPositive ? '+' : '-'}
                              {formatPrice(Math.abs(mv.amount))}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              {formatBs(toBolivares(Math.abs(mv.amount)))}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
