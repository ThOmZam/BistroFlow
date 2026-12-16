import React, { useEffect, useMemo } from 'react';
import {
  DollarSign,
  ArrowRightLeft,
  CheckCircle2,
  AlertCircle,
  Phone,
  Landmark,
  CreditCard,
  Banknote,
  Wallet,
  UserCheck
} from 'lucide-react';
import { useCurrency } from '../context/CurrencyContext';
import NumericInput from './NumericInput';
import type { ChangeCurrency, ChangeMethod } from '../lib/vueltoHelper';
import type { PaymentMethodItem } from '../types';
import {
  FinanceAccount,
  findAccountsForVueltoChannel,
  normalizeMethodCode
} from '../lib/financeAccounts';

const VE_BANKS_SUGGESTIONS = [
  'Banesco',
  'Mercantil',
  'Banco de Venezuela',
  'BBVA Provincial',
  'BNC',
  'Bancamiga',
  'BFC',
  'Banplus',
  'Banco Plaza',
  'Exterior',
  '100% Banco',
  'Sofitasa'
];

interface VueltoChannelOption {
  key: string;
  label: string;
  shortTag: string;
  changeCurrency: ChangeCurrency;
  changeMethod: ChangeMethod;
  paymentMethodId?: string;
  paymentMethodName?: string;
  formattedAmount: string;
}

export interface VueltoDeliverySelectorProps {
  changeUSD: number;
  currentRateBs: number;
  changeCurrency: ChangeCurrency;
  onChangeCurrency: (curr: ChangeCurrency) => void;
  changeMethod: ChangeMethod;
  onChangeMethod: (method: ChangeMethod) => void;
  vueltoPhone?: string;
  onChangeVueltoPhone?: (v: string) => void;
  vueltoBank?: string;
  onChangeVueltoBank?: (v: string) => void;
  vueltoIdNumber?: string;
  onChangeVueltoIdNumber?: (v: string) => void;
  vueltoRef?: string;
  onChangeVueltoRef?: (v: string) => void;
  isCopEnabled?: boolean;
  receivedMethodLabel?: string;
  availableMethods?: PaymentMethodItem[];
  financeAccounts?: FinanceAccount[];
  selectedChangeAccountId?: string;
  onChangeSelectedAccountId?: (accountId: string) => void;
  changePaymentMethodId?: string;
  onChangePaymentMethodId?: (id: string, name?: string) => void;
  showAccountPicker?: boolean;
  allowAbono?: boolean;
  abonoClientId?: string;
  abonoClientName?: string;
  onRequestSelectAbonoClient?: () => void;
  businessDefaultBank?: string;
}

export const VueltoDeliverySelector: React.FC<VueltoDeliverySelectorProps> = ({
  changeUSD,
  currentRateBs,
  changeCurrency,
  onChangeCurrency,
  changeMethod,
  onChangeMethod,
  vueltoPhone = '',
  onChangeVueltoPhone,
  vueltoBank = 'Banesco',
  onChangeVueltoBank,
  vueltoIdNumber = '',
  onChangeVueltoIdNumber,
  vueltoRef = '',
  onChangeVueltoRef,
  isCopEnabled = true,
  receivedMethodLabel,
  availableMethods,
  financeAccounts = [],
  selectedChangeAccountId = '',
  onChangeSelectedAccountId,
  changePaymentMethodId = '',
  onChangePaymentMethodId,
  showAccountPicker = false,
  allowAbono = false,
  abonoClientId = '',
  abonoClientName = '',
  onRequestSelectAbonoClient,
  businessDefaultBank
}) => {
  const { activeCurrency, currencySymbol, copRate, formatPrice, formatCOP } = useCurrency();
  const safeRate = currentRateBs > 0 ? currentRateBs : 1;
  const safeCopRate = copRate > 0 ? copRate : 4000;
  const changeBs = changeUSD * safeRate;
  const changeCOP = Math.round(changeUSD * safeCopRate);
  const currencyLabelPlural =
    activeCurrency === 'EUR' ? 'Euros' : activeCurrency === 'USDT' ? 'USDT' : 'Dólares';

  const enabledMethods = useMemo(() => {
    if (Array.isArray(availableMethods)) {
      return availableMethods.filter(m => m.enabled && m.id !== 'credito' && m.id !== 'saldo_favor');
    }
    return null;
  }, [availableMethods]);

  const activeAccounts = useMemo(
    () => (financeAccounts || []).filter(a => a.isActive !== false),
    [financeAccounts]
  );

  // Build vuelto options strictly from registered & active payment methods / treasury accounts
  const channelOptions = useMemo<VueltoChannelOption[]>(() => {
    const opts: VueltoChannelOption[] = [];
    const hasConfiguredMethods = enabledMethods !== null;

    const hasMethod = (predicate: (m: PaymentMethodItem) => boolean) =>
      hasConfiguredMethods ? enabledMethods!.some(predicate) : true;

    const hasAccount = (predicate: (a: FinanceAccount) => boolean) =>
      activeAccounts.length > 0 ? activeAccounts.some(predicate) : false;

    const divisaMethod = enabledMethods?.find(
      m => normalizeMethodCode(m.id) === 'cash' || (m.type === 'divisa' && m.currency !== 'Bs')
    );
    const hasCashUsdAccount = hasAccount(
      a => a.type === 'cash' && a.displayCurrency === 'ACTIVE'
    );
    if (divisaMethod || (!hasConfiguredMethods && true) || hasCashUsdAccount) {
      opts.push({
        key: 'efectivo_usd',
        label: divisaMethod?.name || `Efectivo ${currencyLabelPlural} (${currencySymbol})`,
        shortTag: activeCurrency,
        changeCurrency: 'USD',
        changeMethod: 'efectivo_usd',
        paymentMethodId: divisaMethod?.id || 'divisa',
        paymentMethodName: divisaMethod?.name || `Efectivo (${activeCurrency})`,
        formattedAmount: `${formatPrice(changeUSD)} ${activeCurrency}`
      });
    }

    const efBsMethod = enabledMethods?.find(
      m => normalizeMethodCode(m.id) === 'efectivo_bs'
    );
    const hasEfBsAccount = hasAccount(
      a =>
        (a.linkedMethods || []).some(lm => normalizeMethodCode(lm) === 'efectivo_bs') ||
        (a.type === 'cash' && a.displayCurrency === 'VES')
    );
    if (efBsMethod || (!hasConfiguredMethods && true) || hasEfBsAccount) {
      opts.push({
        key: 'efectivo_bs',
        label: efBsMethod?.name || 'Efectivo Bolívares (Bs.)',
        shortTag: 'BS',
        changeCurrency: 'Bs',
        changeMethod: 'efectivo_bs',
        paymentMethodId: efBsMethod?.id || 'efectivo_bs',
        paymentMethodName: efBsMethod?.name || 'Efectivo Bs.',
        formattedAmount: `Bs. ${changeBs.toFixed(2)}`
      });
    }

    const pmMethod = enabledMethods?.find(
      m => normalizeMethodCode(m.id) === 'pago_movil' || m.type === 'pago_movil'
    );
    const hasPmAccount = hasAccount(a =>
      (a.linkedMethods || []).some(lm => normalizeMethodCode(lm) === 'pago_movil')
    );
    if (pmMethod || (!hasConfiguredMethods && true) || (!hasConfiguredMethods && hasPmAccount)) {
      opts.push({
        key: 'pago_movil_vuelto',
        label: pmMethod?.name ? `${pmMethod.name} (Vuelto)` : 'Pago Móvil (Bs.)',
        shortTag: 'PM',
        changeCurrency: 'Bs',
        changeMethod: 'pago_movil_vuelto',
        paymentMethodId: pmMethod?.id || 'pago_movil',
        paymentMethodName: pmMethod?.name || 'Pago Móvil',
        formattedAmount: `Bs. ${changeBs.toFixed(2)}`
      });
    }

    const bankTransferMethod = enabledMethods?.find(
      m => normalizeMethodCode(m.id) === 'bank_transfer'
    );
    const hasTransferAccount = hasAccount(a =>
      (a.linkedMethods || []).some(lm => normalizeMethodCode(lm) === 'bank_transfer')
    );
    if (bankTransferMethod || hasTransferAccount) {
      opts.push({
        key: 'transferencia_vuelto',
        label: bankTransferMethod?.name || 'Transferencia Bancaria (Bs.)',
        shortTag: 'TRANSF',
        changeCurrency: 'Bs',
        changeMethod: 'transferencia_vuelto',
        paymentMethodId: bankTransferMethod?.id || 'bank_transfer',
        paymentMethodName: bankTransferMethod?.name || 'Transferencia Bancaria',
        formattedAmount: `Bs. ${changeBs.toFixed(2)}`
      });
    }

    const copMethod = enabledMethods?.find(
      m => normalizeMethodCode(m.id) === 'pesos_cop' || m.currency === 'COP' || m.type === 'pesos_cop'
    );
    if (copMethod || (!hasConfiguredMethods && isCopEnabled)) {
      opts.push({
        key: 'pesos_cop',
        label: copMethod?.name || 'Pesos Colombianos (COP)',
        shortTag: 'COP',
        changeCurrency: 'COP',
        changeMethod: 'pesos_cop',
        paymentMethodId: copMethod?.id || 'pesos_cop',
        paymentMethodName: copMethod?.name || 'Pesos (COP)',
        formattedAmount: formatCOP(changeCOP)
      });
    }

    // Any additional custom registered methods in settings (e.g., Zelle, Binance, etc.)
    if (enabledMethods) {
      const coveredNorms = new Set([
        'cash',
        'efectivo_bs',
        'pago_movil',
        'bank_transfer',
        'pesos_cop',
        'punto',
        'credito',
        'saldo_favor'
      ]);
      for (const m of enabledMethods) {
        const norm = normalizeMethodCode(m.id);
        if (coveredNorms.has(norm)) continue;
        // Include zelle/custom only if staff (showAccountPicker) or if it does not require proof
        if (!showAccountPicker && m.requiresReference) continue;
        const curr: ChangeCurrency =
          m.currency === 'COP' ? 'COP' : m.currency === 'Bs' ? 'Bs' : 'USD';
        const amtText =
          curr === 'COP'
            ? formatCOP(changeCOP)
            : curr === 'Bs'
              ? `Bs. ${changeBs.toFixed(2)}`
              : `${formatPrice(changeUSD)} ${activeCurrency}`;
        opts.push({
          key: `custom_${m.id}`,
          label: m.name,
          shortTag: m.currency || activeCurrency,
          changeCurrency: curr,
          changeMethod: 'custom_vuelto',
          paymentMethodId: m.id,
          paymentMethodName: m.name,
          formattedAmount: amtText
        });
      }
    }

    if (allowAbono) {
      opts.push({
        key: 'abono_cliente',
        label: 'Abono a Cuenta Cliente (CRM)',
        shortTag: 'ABONO',
        changeCurrency: 'USD',
        changeMethod: 'abono_cliente',
        paymentMethodId: 'abono_cliente',
        paymentMethodName: 'Saldo a Favor CRM',
        formattedAmount: `+${formatPrice(changeUSD)}`
      });
    }

    return opts;
  }, [
    enabledMethods,
    activeAccounts,
    currencyLabelPlural,
    currencySymbol,
    activeCurrency,
    changeUSD,
    changeBs,
    changeCOP,
    isCopEnabled,
    showAccountPicker,
    allowAbono,
    formatPrice,
    formatCOP
  ]);

  const activeOption = useMemo(() => {
    return (
      channelOptions.find(o => {
        if (changeMethod === 'custom_vuelto') {
          return o.changeMethod === 'custom_vuelto' && o.paymentMethodId === changePaymentMethodId;
        }
        return o.changeMethod === changeMethod;
      }) || channelOptions[0]
    );
  }, [channelOptions, changeMethod, changePaymentMethodId]);

  // Keep changeMethod synced if current selection is not among enabled registered methods
  useEffect(() => {
    if (!activeOption) return;
    if (
      activeOption.changeMethod !== changeMethod ||
      (activeOption.changeMethod === 'custom_vuelto' &&
        activeOption.paymentMethodId !== changePaymentMethodId)
    ) {
      onChangeCurrency(activeOption.changeCurrency);
      onChangeMethod(activeOption.changeMethod);
      onChangePaymentMethodId?.(activeOption.paymentMethodId || '', activeOption.paymentMethodName);
    }
  }, [activeOption, changeMethod, changePaymentMethodId]);

  const matchingAccounts = useMemo(() => {
    if (!showAccountPicker || changeMethod === 'abono_cliente') return [];
    const preferred = findAccountsForVueltoChannel(
      activeAccounts,
      changeMethod,
      activeOption?.paymentMethodId || changePaymentMethodId
    );
    return preferred.length > 0 ? preferred : activeAccounts;
  }, [showAccountPicker, activeAccounts, changeMethod, activeOption, changePaymentMethodId]);

  useEffect(() => {
    if (!showAccountPicker || !onChangeSelectedAccountId) return;
    if (changeMethod === 'abono_cliente') {
      if (selectedChangeAccountId) onChangeSelectedAccountId('');
      return;
    }
    if (matchingAccounts.length > 0) {
      const stillValid = matchingAccounts.some(a => a.id === selectedChangeAccountId);
      if (!stillValid) {
        onChangeSelectedAccountId(matchingAccounts[0].id);
      }
    }
  }, [showAccountPicker, changeMethod, matchingAccounts, selectedChangeAccountId]);

  const bankSuggestions = useMemo(() => {
    const list = new Set<string>();
    if (businessDefaultBank) list.add(businessDefaultBank);
    activeAccounts.forEach(a => {
      if (a.type === 'bank_ves' && a.name) list.add(a.name);
    });
    VE_BANKS_SUGGESTIONS.forEach(b => list.add(b));
    return Array.from(list);
  }, [businessDefaultBank, activeAccounts]);

  if (changeUSD <= 0.005) {
    return (
      <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-2.5 text-center text-xs text-emerald-900 font-extrabold">
        ✓ Pago Exacto — No requiere entregar vuelto
      </div>
    );
  }

  const isCrossCurrency =
    changeMethod !== 'abono_cliente' &&
    ((receivedMethodLabel === 'USD' && changeMethod !== 'efectivo_usd') ||
      (receivedMethodLabel === 'COP' && changeMethod !== 'pesos_cop') ||
      (receivedMethodLabel === 'Bs' && changeMethod !== 'efectivo_bs'));

  return (
    <div className="space-y-3">
      {/* Registered Vuelto Channels */}
      <div className="space-y-1.5">
        <label className="text-[10px] font-extrabold uppercase text-slate-600 block">
          ¿Cómo deseas entregar / acreditar el vuelto?
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {channelOptions.map(opt => {
            const isSelected =
              opt.changeMethod === 'custom_vuelto'
                ? changeMethod === 'custom_vuelto' && changePaymentMethodId === opt.paymentMethodId
                : changeMethod === opt.changeMethod;
            const isAbonoOpt = opt.changeMethod === 'abono_cliente';
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => {
                  onChangeCurrency(opt.changeCurrency);
                  onChangeMethod(opt.changeMethod);
                  onChangePaymentMethodId?.(opt.paymentMethodId || '', opt.paymentMethodName);
                }}
                className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${
                  isSelected
                    ? isAbonoOpt
                      ? 'bg-indigo-900 text-white border-indigo-950 shadow-2xs'
                      : 'bg-emerald-800 text-white border-emerald-900 shadow-2xs'
                    : isAbonoOpt
                      ? 'bg-indigo-50/70 text-indigo-950 border-indigo-200 hover:bg-indigo-100/80'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <div className="min-w-0">
                  <span className="text-[11px] font-black block truncate">{opt.label}</span>
                  <span
                    className={`text-[10px] font-mono font-bold block ${
                      isSelected ? 'text-white/85' : 'text-slate-500'
                    }`}
                  >
                    {opt.formattedAmount}
                  </span>
                </div>
                <span
                  className={`text-[9px] font-black uppercase px-1.5 py-0.5 rounded shrink-0 ${
                    isSelected
                      ? 'bg-white/20 text-white'
                      : isAbonoOpt
                        ? 'bg-indigo-200/70 text-indigo-900'
                        : 'bg-slate-200/80 text-slate-700'
                  }`}
                >
                  {opt.shortTag}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Staff-only: Registered Source Treasury Account / Bank */}
      {showAccountPicker && changeMethod !== 'abono_cliente' && activeAccounts.length > 0 && (
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 space-y-1.5">
          <label className="text-[10px] font-black uppercase text-slate-600 flex items-center gap-1.5">
            <Wallet size={12} className="text-slate-500" />
            Banco / Caja de Origen del Vuelto (Registrado en Tesorería)
          </label>
          <select
            value={selectedChangeAccountId}
            onChange={e => onChangeSelectedAccountId?.(e.target.value)}
            className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-800 outline-none focus:border-slate-900 cursor-pointer"
          >
            {matchingAccounts.map(acc => (
              <option key={acc.id} value={acc.id}>
                {acc.name} {acc.bankOrDetail ? `(${acc.bankOrDetail})` : ''}
              </option>
            ))}
            {matchingAccounts.length < activeAccounts.length && (
              <optgroup label="Otras Cuentas Registradas">
                {activeAccounts
                  .filter(a => !matchingAccounts.some(m => m.id === a.id))
                  .map(acc => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} {acc.bankOrDetail ? `(${acc.bankOrDetail})` : ''}
                    </option>
                  ))}
              </optgroup>
            )}
          </select>
        </div>
      )}

      {/* Summary when USD cash */}
      {changeMethod === 'efectivo_usd' && (
        <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-2.5 flex items-center justify-between text-xs">
          <span className="font-bold text-emerald-900">Vuelto en Efectivo ({activeCurrency}):</span>
          <span className="font-black font-mono text-emerald-950">
            {formatPrice(changeUSD)} {activeCurrency}
          </span>
        </div>
      )}

      {/* Summary when COP */}
      {changeMethod === 'pesos_cop' && (
        <div className="bg-amber-50/90 border border-amber-200 rounded-xl p-3 space-y-1 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-black text-amber-950 uppercase text-[10px] tracking-wider">
              Vuelto en Pesos Colombianos (COP)
            </span>
            <span className="font-black font-mono text-sm text-amber-950">
              {formatCOP(changeCOP)}
            </span>
          </div>
          <p className="text-[10px] font-semibold text-amber-800">
            Tasa: 1 {currencySymbol} = {safeCopRate.toLocaleString('es-CO')} COP · Equivale a {formatPrice(changeUSD)}
          </p>
        </div>
      )}

      {/* Details for electronic / bank vuelto */}
      {(changeMethod === 'pago_movil_vuelto' ||
        changeMethod === 'transferencia_vuelto' ||
        changeMethod === 'custom_vuelto') && (
        <div className="bg-indigo-50/90 border border-indigo-200 rounded-xl p-3 space-y-2.5 text-xs">
          <span className="font-black text-indigo-950 text-[10px] uppercase block tracking-wider">
            Datos del Envío de Vuelto ({activeOption?.label} ·{' '}
            {changeCurrency === 'Bs'
              ? `Bs. ${changeBs.toFixed(2)}`
              : changeCurrency === 'COP'
                ? formatCOP(changeCOP)
                : formatPrice(changeUSD)})
          </span>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">
                {changeMethod === 'custom_vuelto' ? 'Teléfono / Correo / Cuenta Destino' : 'Teléfono Cliente'}
              </label>
              <div className="relative">
                <Phone size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={vueltoPhone}
                  onChange={(e) => onChangeVueltoPhone && onChangeVueltoPhone(e.target.value)}
                  placeholder={changeMethod === 'custom_vuelto' ? 'Cuenta / Correo / Tel' : '0412-1234567'}
                  className="w-full pl-7 pr-2 py-1.5 bg-white border border-indigo-200 rounded-lg text-xs font-mono font-bold text-slate-800 outline-none focus:border-indigo-600"
                />
              </div>
            </div>

            <div>
              <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">
                Banco / Plataforma Destino
              </label>
              <div className="relative">
                <Landmark size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  list="ve-banks-suggestions"
                  value={vueltoBank}
                  onChange={(e) => onChangeVueltoBank && onChangeVueltoBank(e.target.value)}
                  placeholder="Ej. Banesco, Mercantil..."
                  className="w-full pl-7 pr-2 py-1.5 bg-white border border-indigo-200 rounded-lg text-xs font-bold text-slate-800 outline-none focus:border-indigo-600"
                />
                <datalist id="ve-banks-suggestions">
                  {bankSuggestions.map(b => (
                    <option key={b} value={b} />
                  ))}
                </datalist>
              </div>
            </div>

            <div>
              <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">
                Cédula / RIF
              </label>
              <div className="relative">
                <CreditCard size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={vueltoIdNumber}
                  onChange={(e) => onChangeVueltoIdNumber && onChangeVueltoIdNumber(e.target.value)}
                  placeholder="V-12345678"
                  className="w-full pl-7 pr-2 py-1.5 bg-white border border-indigo-200 rounded-lg text-xs font-mono font-bold text-slate-800 outline-none focus:border-indigo-600"
                />
              </div>
            </div>

            <div>
              <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">
                Nro. Ref Envío (Opcional)
              </label>
              <input
                type="text"
                value={vueltoRef}
                onChange={(e) => onChangeVueltoRef && onChangeVueltoRef(e.target.value)}
                placeholder="Ej. 984102"
                className="w-full px-2.5 py-1.5 bg-white border border-indigo-200 rounded-lg text-xs font-mono font-bold text-slate-800 outline-none focus:border-indigo-600"
              />
            </div>
          </div>
        </div>
      )}

      {/* Abono a Cuenta Cliente (CRM) Box */}
      {changeMethod === 'abono_cliente' && (
        <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-3 space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-indigo-950 font-black">
              <UserCheck size={15} className="text-indigo-700 shrink-0" />
              <span>Abono a Saldo a Favor (CRM)</span>
            </div>
            <span className="font-black font-mono text-sm text-indigo-800 bg-white px-2 py-0.5 rounded-lg border border-indigo-200">
              +{formatPrice(changeUSD)}
            </span>
          </div>

          {abonoClientId || abonoClientName ? (
            <p className="text-[11px] text-indigo-900 font-semibold leading-snug">
              Se acreditarán <strong>{formatPrice(changeUSD)}</strong> al saldo a favor de{' '}
              <strong>{abonoClientName || 'Cliente seleccionado'}</strong> para futuros consumos. El dinero completo permanece registrado en tu cuenta receptora sin generar salida de vuelto.
            </p>
          ) : (
            <div className="bg-amber-50 border border-amber-300 rounded-lg p-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-950">
              <span className="font-bold">
                ⚠️ Selecciona o registra el cliente en el bloque <strong>Control de Cliente (CRM)</strong> abajo para acreditar este saldo.
              </span>
              {onRequestSelectAbonoClient && (
                <button
                  type="button"
                  onClick={onRequestSelectAbonoClient}
                  className="px-2.5 py-1 bg-indigo-700 hover:bg-indigo-800 text-white rounded-lg text-[10px] font-black uppercase cursor-pointer"
                >
                  Elegir Cliente CRM
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {isCrossCurrency && (
        <p className="text-[10px] text-slate-500 bg-slate-50 border border-slate-200/80 rounded-lg px-2.5 py-1.5 font-medium leading-snug">
          Al confirmar el cobro, el vuelto se descontará automáticamente del banco/caja seleccionado en <strong>Caja</strong> y <strong>Bancos y Cuentas</strong>, manteniendo la venta exacta sin alterar ingresos ni gastos.
        </p>
      )}
    </div>
  );
};

export interface DivisaCashCalculatorProps {
  totalUSD: number;
  currentRateBs: number;
  cashReceivedUSD: number;
  onChangeCashReceivedUSD: (val: number) => void;
  changeCurrency: ChangeCurrency;
  onChangeCurrency: (curr: ChangeCurrency) => void;
  changeMethod: ChangeMethod;
  onChangeMethod: (method: ChangeMethod) => void;
  vueltoPhone?: string;
  onChangeVueltoPhone?: (v: string) => void;
  vueltoBank?: string;
  onChangeVueltoBank?: (v: string) => void;
  vueltoIdNumber?: string;
  onChangeVueltoIdNumber?: (v: string) => void;
  vueltoRef?: string;
  onChangeVueltoRef?: (v: string) => void;
  isCopEnabled?: boolean;
  readOnly?: boolean;
  availableMethods?: PaymentMethodItem[];
  financeAccounts?: FinanceAccount[];
  selectedChangeAccountId?: string;
  onChangeSelectedAccountId?: (accountId: string) => void;
  changePaymentMethodId?: string;
  onChangePaymentMethodId?: (id: string, name?: string) => void;
  showAccountPicker?: boolean;
  allowAbono?: boolean;
  abonoClientId?: string;
  abonoClientName?: string;
  onRequestSelectAbonoClient?: () => void;
  businessDefaultBank?: string;
  igtfUSD?: number;
  baseTotalUSD?: number;
}

export const DivisaCashCalculator: React.FC<DivisaCashCalculatorProps> = ({
  totalUSD,
  currentRateBs,
  cashReceivedUSD,
  onChangeCashReceivedUSD,
  changeCurrency,
  onChangeCurrency,
  changeMethod,
  onChangeMethod,
  vueltoPhone = '',
  onChangeVueltoPhone,
  vueltoBank = 'Banesco',
  onChangeVueltoBank,
  vueltoIdNumber = '',
  onChangeVueltoIdNumber,
  vueltoRef = '',
  onChangeVueltoRef,
  isCopEnabled = true,
  readOnly = false,
  availableMethods,
  financeAccounts = [],
  selectedChangeAccountId = '',
  onChangeSelectedAccountId,
  changePaymentMethodId = '',
  onChangePaymentMethodId,
  showAccountPicker = false,
  allowAbono = false,
  abonoClientId = '',
  abonoClientName = '',
  onRequestSelectAbonoClient,
  businessDefaultBank,
  igtfUSD = 0,
  baseTotalUSD
}) => {
  const { activeCurrency, currencySymbol, copRate, formatPrice, formatBs, formatCOP } = useCurrency();
  const safeRate = currentRateBs > 0 ? currentRateBs : 1;
  const safeCopRate = copRate > 0 ? copRate : 4000;

  const presets: { label: string; value: number }[] = [
    { label: 'Exacto', value: Math.round(totalUSD * 100) / 100 },
    ...[5, 10, 20, 50, 100]
      .filter(val => val >= totalUSD)
      .map(val => ({ label: formatPrice(val), value: val }))
  ];

  const changeUSD = Math.max(0, cashReceivedUSD - totalUSD);
  const changeBs = changeUSD * safeRate;
  const changeCOP = Math.round(changeUSD * safeCopRate);
  const isShortage = cashReceivedUSD > 0 && cashReceivedUSD < totalUSD - 0.005;
  const shortageUSD = totalUSD - cashReceivedUSD;
  const shortageBs = shortageUSD * safeRate;

  return (
    <div className="bg-gradient-to-br from-emerald-50/90 via-emerald-50/40 to-teal-50/60 border border-emerald-200/90 rounded-2xl p-4 sm:p-5 shadow-xs space-y-4 font-sans text-slate-800">
      {/* Header Info */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-emerald-200/70">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
            <DollarSign size={18} strokeWidth={2.5} />
          </div>
          <div>
            <h4 className="font-black text-xs sm:text-sm text-emerald-950 uppercase tracking-wide flex items-center gap-1.5">
              Pago en Divisa / Efectivo ({currencySymbol})
            </h4>
            <p className="text-[10px] sm:text-xs text-emerald-800 font-medium">
              Calculadora de billete recibido y entrega de vuelto conectado a métodos y bancos
            </p>
          </div>
        </div>

        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-emerald-100/80 border border-emerald-300/80 rounded-full text-[10px] font-black text-emerald-900 self-start sm:self-center">
          <CheckCircle2 size={12} className="text-emerald-600 shrink-0" />
          <span>Sin referencia ni comprobante obligatorio</span>
        </div>
      </div>

      {/* Bill summary vs Rate */}
      <div className="grid grid-cols-2 gap-2 sm:gap-3 text-xs">
        <div className="bg-white/90 p-3 rounded-xl border border-emerald-100 shadow-2xs">
          <span className="text-[9px] text-slate-400 font-bold uppercase tracking-wider block">
            {igtfUSD > 0 ? 'Total con IGTF (3%)' : 'Total de la Cuenta'}
          </span>
          <span className="font-black text-sm text-slate-900 font-mono">{formatPrice(totalUSD)} {activeCurrency}</span>
          {igtfUSD > 0 && baseTotalUSD !== undefined && (
            <span className="text-[10px] text-emerald-700 font-bold block mt-0.5 font-mono">
              Base {formatPrice(baseTotalUSD)} + IGTF {formatPrice(igtfUSD)}
            </span>
          )}
        </div>
        <div className="bg-white/90 p-3 rounded-xl border border-emerald-100 shadow-2xs">
          <span className="text-[9px] text-slate-400 font-bold uppercase tracking-wider block">Total en Bolívares ({safeRate.toFixed(2)} Bs/{currencySymbol})</span>
          <span className="font-black text-sm text-emerald-700 font-mono">{formatBs(totalUSD * safeRate)}</span>
        </div>
      </div>

      {!readOnly && (
        <>
          {/* Amount Received Input */}
          <div className="space-y-2">
            <div className="flex justify-between items-center">
              <label className="text-[10px] font-black uppercase tracking-wider text-slate-700 flex items-center gap-1">
                <Banknote size={13} className="text-emerald-600" />
                Cantidad / Billete Recibido ({activeCurrency})
              </label>
              {cashReceivedUSD > 0 && (
                <button
                  type="button"
                  onClick={() => onChangeCashReceivedUSD(0)}
                  className="text-[10px] font-bold text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  Limpiar
                </button>
              )}
            </div>

            <div className="relative">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-black text-slate-400 text-xs">{currencySymbol}</span>
              <NumericInput
                step="0.01"
                min="0"
                value={cashReceivedUSD || ''}
                onChange={(e) => onChangeCashReceivedUSD(parseFloat(e.target.value) || 0)}
                placeholder={`Ej. ${(Math.ceil(totalUSD / 5) * 5 || totalUSD).toFixed(2)}`}
                className="w-full pl-11 pr-4 py-3 bg-white border border-emerald-300 rounded-xl font-mono font-black text-base text-slate-900 outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 transition-all shadow-2xs"
              />
            </div>

            {/* Quick Presets Chips */}
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span className="text-[10px] font-bold text-slate-400 mr-1">Rápido:</span>
              {presets.map((p, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onChangeCashReceivedUSD(p.value)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold transition-all cursor-pointer border ${
                    cashReceivedUSD === p.value
                      ? 'bg-emerald-700 text-white border-emerald-800 shadow-2xs'
                      : 'bg-white text-slate-700 border-emerald-200 hover:bg-emerald-100/70'
                  }`}
                >
                  {p.label === 'Exacto' ? `Exacto (${formatPrice(p.value)})` : p.label}
                </button>
              ))}
            </div>
          </div>

          {/* Shortage Warning */}
          {isShortage && (
            <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 flex items-start gap-2.5 text-amber-900 text-xs shadow-2xs">
              <AlertCircle size={16} className="text-amber-600 shrink-0 mt-0.5" />
              <div>
                <span className="font-extrabold block text-amber-950">Monto insuficiente</span>
                <span>Faltan <strong>{formatPrice(shortageUSD)} {activeCurrency}</strong> (Bs. {shortageBs.toFixed(2)}) para completar el total.</span>
              </div>
            </div>
          )}

          {/* Change Result Panel (When cash received >= total) */}
          {cashReceivedUSD >= totalUSD - 0.005 && cashReceivedUSD > 0 && (
            <div className="bg-white border border-emerald-300 rounded-xl p-4 space-y-3.5 shadow-2xs">
              <div className="flex justify-between items-center pb-2 border-b border-slate-100">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 flex items-center gap-1">
                  <ArrowRightLeft size={13} className="text-emerald-600" />
                  Vuelto Total a Entregar / Abonar
                </span>
                <div className="text-right">
                  <span className="font-black text-emerald-700 text-sm font-mono block">
                    {formatPrice(changeUSD)} {activeCurrency}
                  </span>
                  <span className="text-[10px] text-slate-500 font-mono font-extrabold">
                    (= Bs. {changeBs.toFixed(2)}{isCopEnabled ? ` · ${formatCOP(changeCOP)}` : ''})
                  </span>
                </div>
              </div>

              <VueltoDeliverySelector
                changeUSD={changeUSD}
                currentRateBs={safeRate}
                changeCurrency={changeCurrency}
                onChangeCurrency={onChangeCurrency}
                changeMethod={changeMethod}
                onChangeMethod={onChangeMethod}
                vueltoPhone={vueltoPhone}
                onChangeVueltoPhone={onChangeVueltoPhone}
                vueltoBank={vueltoBank}
                onChangeVueltoBank={onChangeVueltoBank}
                vueltoIdNumber={vueltoIdNumber}
                onChangeVueltoIdNumber={onChangeVueltoIdNumber}
                vueltoRef={vueltoRef}
                onChangeVueltoRef={onChangeVueltoRef}
                isCopEnabled={isCopEnabled}
                receivedMethodLabel="USD"
                availableMethods={availableMethods}
                financeAccounts={financeAccounts}
                selectedChangeAccountId={selectedChangeAccountId}
                onChangeSelectedAccountId={onChangeSelectedAccountId}
                changePaymentMethodId={changePaymentMethodId}
                onChangePaymentMethodId={onChangePaymentMethodId}
                showAccountPicker={showAccountPicker}
                allowAbono={allowAbono}
                abonoClientId={abonoClientId}
                abonoClientName={abonoClientName}
                onRequestSelectAbonoClient={onRequestSelectAbonoClient}
                businessDefaultBank={businessDefaultBank}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
};

