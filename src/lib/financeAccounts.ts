export type FinanceAccountType = 'cash' | 'bank_ves' | 'bank_foreign' | 'pos' | 'wallet';
export type AccountDisplayCurrency = 'ACTIVE' | 'VES' | 'COP';

export interface FinanceAccount {
  id: string;
  name: string;
  type: FinanceAccountType;
  displayCurrency: AccountDisplayCurrency;
  linkedMethods: string[];
  initialBalance: number; // Stored in active/base pricing currency
  bankOrDetail?: string;
  isActive?: boolean;
  createdAt?: string;
}

export interface AccountTransfer {
  id: string;
  fromAccountId: string;
  fromAccountName: string;
  toAccountId: string;
  toAccountName: string;
  amount: number; // In active/base currency units
  amountBs: number;
  amountCOP?: number;
  commission: number; // Optional fee deducted on destination/cost
  exchangeRateUsed: number;
  copRateUsed?: number;
  currencyAtTransfer: string;
  reference?: string;
  note?: string;
  isVueltoTransfer?: boolean;
  vueltoChangeMethod?: string;
  timestamp: string;
}

export interface AccountMovement {
  id: string;
  timestamp: string;
  kind: 'income' | 'expense' | 'transfer_in' | 'transfer_out';
  description: string;
  category: string;
  amount: number; // Positive for inflows, negative for outflows
  reference?: string;
  paymentMethod?: string;
}

export interface ComputedFinanceAccount extends FinanceAccount {
  totalIncomes: number;
  totalExpenses: number;
  totalTransfersIn: number;
  totalTransfersOut: number;
  realBalance: number;
  movementCount: number;
  movements: AccountMovement[];
}

export interface PaymentMethodDefinition {
  id: string;
  label: string;
  shortLabel: string;
  defaultDisplayCurrency: AccountDisplayCurrency;
  aliases: string[];
}

export const PAYMENT_METHOD_DEFINITIONS: PaymentMethodDefinition[] = [
  {
    id: 'cash',
    label: 'Efectivo (Divisas)',
    shortLabel: 'Efectivo Divisas',
    defaultDisplayCurrency: 'ACTIVE',
    aliases: ['cash', 'divisa', 'efectivo', 'efectivo_usd', 'efectivo_eur']
  },
  {
    id: 'pago_movil',
    label: 'Pago Móvil (Bs.)',
    shortLabel: 'Pago Móvil',
    defaultDisplayCurrency: 'VES',
    aliases: ['pago_movil', 'pagomovil']
  },
  {
    id: 'punto',
    label: 'Punto de Venta / Tarjetas (Bs.)',
    shortLabel: 'Punto de Venta',
    defaultDisplayCurrency: 'VES',
    aliases: ['punto', 'card', 'punto_de_venta', 'tarjeta', 'tarjeta_debito', 'tarjeta_credito']
  },
  {
    id: 'zelle',
    label: 'Zelle',
    shortLabel: 'Zelle',
    defaultDisplayCurrency: 'ACTIVE',
    aliases: ['zelle']
  },
  {
    id: 'efectivo_bs',
    label: 'Efectivo Bolívares (Bs.)',
    shortLabel: 'Efectivo Bs.',
    defaultDisplayCurrency: 'VES',
    aliases: ['efectivo_bs', 'cash_bs']
  },
  {
    id: 'bank_transfer',
    label: 'Transferencia Bancaria',
    shortLabel: 'Transf. Bancaria',
    defaultDisplayCurrency: 'VES',
    aliases: ['bank_transfer', 'transfer_bank', 'transferencia']
  },
  {
    id: 'binance',
    label: 'Binance / USDT',
    shortLabel: 'Binance / USDT',
    defaultDisplayCurrency: 'ACTIVE',
    aliases: ['binance', 'usdt', 'crypto']
  },
  {
    id: 'pesos_cop',
    label: 'Pesos Colombianos (COP)',
    shortLabel: 'Pesos (COP)',
    defaultDisplayCurrency: 'COP',
    aliases: ['pesos_cop', 'cop', 'efectivo_cop', 'pesos']
  }
];

export function normalizeMethodCode(method?: string): string {
  const m = (method || '').trim().toLowerCase();
  if (!m) return '';
  if (m === 'abono_cliente' || m === 'saldo_favor' || m === 'abono_crm' || m === 'abono') {
    return 'saldo_favor';
  }
  for (const def of PAYMENT_METHOD_DEFINITIONS) {
    if (def.id === m || def.aliases.includes(m)) {
      return def.id;
    }
  }
  return m;
}

export function getPaymentMethodDisplayName(methodId: string): string {
  const normalized = normalizeMethodCode(methodId);
  if (normalized === 'saldo_favor') return 'Saldo a Favor (CRM)';
  if (normalized === 'ajuste_inventario') return 'Ajuste de Inventario';
  const found = PAYMENT_METHOD_DEFINITIONS.find(d => d.id === normalized);
  return found ? found.shortLabel : methodId;
}

/**
 * Determines whether a payment method incurs Venezuelan 3% IGTF (foreign currency cash/COP/Zelle/foreign wallets).
 * Excludes VES/Bs methods, crédito (no cash collected yet), saldo_favor (pre-collected), mixto (per-leg), and ajuste_inventario.
 */
export function isIgtfEligibleMethod(
  methodId?: string,
  currency?: string,
  methodMeta?: { currency?: string; type?: string } | null
): boolean {
  const raw = (methodId || '').trim().toLowerCase();
  const norm = normalizeMethodCode(raw);
  if (!norm) return false;
  if (['credito', 'saldo_favor', 'ajuste_inventario', 'mixto', 'por_cobrar'].includes(norm)) return false;
  const curr = (currency || methodMeta?.currency || '').trim().toUpperCase();
  if (curr === 'VES' || curr === 'BS') return false;
  if (['pago_movil', 'punto', 'efectivo_bs', 'bank_transfer'].includes(norm)) return false;
  if (['cash', 'pesos_cop', 'zelle'].includes(norm)) return true;
  if (curr === 'COP' || methodMeta?.type === 'pesos_cop') return true;
  if (['USD', 'EUR', 'USDT'].includes(curr)) return true;
  return false;
}

export function getDefaultFinanceAccounts(settings?: any): Omit<FinanceAccount, 'id'>[] {
  const now = new Date().toISOString();
  const pmBank = settings?.pagoMovilBanco || 'Banesco';
  const pmDetail = [settings?.pagoMovilBanco, settings?.pagoMovilPhone].filter(Boolean).join(' · ') || 'Cuenta Nacional Bs.';
  const zelleDetail = [settings?.zelleName, settings?.zelleEmail].filter(Boolean).join(' · ') || 'Transferencias Internacionales';

  return [
    {
      name: 'Caja Efectivo (Divisas)',
      type: 'cash',
      displayCurrency: 'ACTIVE',
      linkedMethods: ['cash'],
      initialBalance: 0,
      bankOrDetail: 'Efectivo físico en caja principal / bóveda',
      isActive: true,
      createdAt: now
    },
    {
      name: `Pago Móvil · ${pmBank}`,
      type: 'bank_ves',
      displayCurrency: 'VES',
      linkedMethods: ['pago_movil'],
      initialBalance: 0,
      bankOrDetail: pmDetail,
      isActive: true,
      createdAt: now
    },
    {
      name: 'Punto de Venta (Tarjetas)',
      type: 'pos',
      displayCurrency: 'VES',
      linkedMethods: ['punto'],
      initialBalance: 0,
      bankOrDetail: 'Lotes de débito/crédito por liquidar a banco',
      isActive: true,
      createdAt: now
    },
    {
      name: 'Zelle / Banco Exterior',
      type: 'bank_foreign',
      displayCurrency: 'ACTIVE',
      linkedMethods: ['zelle'],
      initialBalance: 0,
      bankOrDetail: zelleDetail,
      isActive: true,
      createdAt: now
    },
    {
      name: 'Efectivo Bolívares',
      type: 'cash',
      displayCurrency: 'VES',
      linkedMethods: ['efectivo_bs'],
      initialBalance: 0,
      bankOrDetail: 'Caja física en Bolívares',
      isActive: true,
      createdAt: now
    },
    {
      name: 'Banco Transferencias',
      type: 'bank_ves',
      displayCurrency: 'VES',
      linkedMethods: ['bank_transfer'],
      initialBalance: 0,
      bankOrDetail: 'Transferencias bancarias nacionales',
      isActive: true,
      createdAt: now
    },
    {
      name: 'Caja Pesos Colombianos (COP)',
      type: 'cash',
      displayCurrency: 'COP',
      linkedMethods: ['pesos_cop'],
      initialBalance: 0,
      bankOrDetail: 'Efectivo y transferencias en Pesos Colombianos',
      isActive: true,
      createdAt: now
    }
  ];
}

export function findAccountsForMethod(
  accounts: FinanceAccount[],
  methodId?: string,
  methodMeta?: { currency?: string; requiresReference?: boolean; type?: string } | null
): FinanceAccount[] {
  const activeAccounts = accounts.filter(a => a.isActive !== false);
  const raw = (methodId || '').trim().toLowerCase();
  const norm = normalizeMethodCode(methodId);
  if (!raw && !norm) return [];

  const direct = activeAccounts.filter(acc =>
    (acc.linkedMethods || []).some(m => {
      const ml = (m || '').trim().toLowerCase();
      return ml === raw || (norm !== '' && normalizeMethodCode(m) === norm);
    })
  );
  if (direct.length > 0) return direct;

  if (norm === 'pesos_cop' || (methodMeta && ((methodMeta.currency || '').toUpperCase() === 'COP' || methodMeta.type === 'pesos_cop'))) {
    return activeAccounts.filter(
      a => a.displayCurrency === 'COP' || /\b(cop|peso|pesos)\b/i.test(`${a.name || ''} ${a.bankOrDetail || ''}`)
    );
  }
  if (!methodMeta) return [];
  const curr = (methodMeta.currency || '').toUpperCase();
  const reqRef = Boolean(methodMeta.requiresReference);
  if (curr === 'BS' || curr === 'VES') {
    return activeAccounts.filter(a =>
      reqRef ? (a.type === 'bank_ves' || a.type === 'pos') : (a.type === 'cash' && a.displayCurrency === 'VES')
    );
  }
  if (curr === 'USD' || curr === 'EUR' || curr === 'USDT') {
    return activeAccounts.filter(a =>
      reqRef ? (a.type === 'bank_foreign' || a.type === 'wallet') : (a.type === 'cash' && a.displayCurrency === 'ACTIVE')
    );
  }
  return [];
}

export function findAccountsForVueltoChannel(
  accounts: FinanceAccount[],
  changeMethod: string,
  changePaymentMethodId?: string
): FinanceAccount[] {
  if (changeMethod === 'abono_cliente') return [];
  const activeAccounts = accounts.filter(a => a.isActive !== false);

  if (changePaymentMethodId) {
    const byId = findAccountsForMethod(activeAccounts, changePaymentMethodId);
    if (byId.length > 0) return byId;
  }

  let fallbackCode = 'cash';
  if (changeMethod === 'efectivo_bs') fallbackCode = 'efectivo_bs';
  else if (changeMethod === 'pago_movil_vuelto') fallbackCode = 'pago_movil';
  else if (changeMethod === 'transferencia_vuelto') fallbackCode = 'bank_transfer';
  else if (changeMethod === 'pesos_cop') fallbackCode = 'pesos_cop';

  const matched = findAccountsForMethod(activeAccounts, fallbackCode);
  if (matched.length > 0) return matched;

  if (changeMethod === 'transferencia_vuelto' || changeMethod === 'pago_movil_vuelto') {
    return activeAccounts.filter(a => a.type === 'bank_ves');
  }
  if (changeMethod === 'efectivo_bs') {
    return activeAccounts.filter(a => a.displayCurrency === 'VES');
  }
  if (changeMethod === 'pesos_cop') {
    return activeAccounts.filter(a => a.displayCurrency === 'COP' || a.type === 'cash');
  }
  return activeAccounts.filter(a => a.type === 'cash' || a.type === 'bank_foreign' || a.type === 'wallet');
}

export function findAccountForEntry(
  accounts: FinanceAccount[],
  entry: { financeAccountId?: string; paymentMethod?: string }
): FinanceAccount | undefined {
  const activeAccounts = accounts.filter(a => a.isActive !== false);
  if (entry.financeAccountId) {
    const exact = activeAccounts.find(a => a.id === entry.financeAccountId);
    if (exact) return exact;
  }

  const raw = (entry.paymentMethod || '').trim().toLowerCase();
  if (raw) {
    const exactRaw = activeAccounts.find(acc =>
      (acc.linkedMethods || []).some(m => (m || '').trim().toLowerCase() === raw)
    );
    if (exactRaw) return exactRaw;
  }

  const normalized = normalizeMethodCode(entry.paymentMethod);
  if (!normalized) return undefined;

  return activeAccounts.find(acc =>
    (acc.linkedMethods || []).some(m => normalizeMethodCode(m) === normalized)
  );
}

export function computeAccountBalances(
  accounts: FinanceAccount[],
  entries: Array<{
    id?: string;
    type: 'income' | 'expense';
    category: string;
    amount: number;
    description: string;
    timestamp: string;
    paymentMethod: string;
    paymentReference?: string;
    financeAccountId?: string;
  }>,
  transfers: AccountTransfer[]
): {
  computedAccounts: ComputedFinanceAccount[];
  totalLiquidBalance: number;
  unassignedEntries: typeof entries;
  unassignedNet: number;
} {
  const activeAccounts = accounts.filter(a => a.isActive !== false);

  const map = new Map<string, ComputedFinanceAccount>();
  activeAccounts.forEach(acc => {
    map.set(acc.id, {
      ...acc,
      totalIncomes: 0,
      totalExpenses: 0,
      totalTransfersIn: 0,
      totalTransfersOut: 0,
      realBalance: Number(acc.initialBalance || 0),
      movementCount: 0,
      movements: []
    });
  });

  const unassignedEntries: typeof entries = [];
  let unassignedNet = 0;

  // 1. Apply sales & manual ledger entries (skip credit-only, pre-deposited abono redemptions, and non-cash inventory adjustments)
  entries.forEach((entry, idx) => {
    const methodLower = (entry.paymentMethod || '').toLowerCase();
    if (
      methodLower === 'credito' ||
      methodLower === 'saldo_favor' ||
      methodLower === 'abono_crm' ||
      methodLower === 'ajuste_inventario'
    ) return;

    const amt = Number(entry.amount || 0);
    const matched = findAccountForEntry(activeAccounts, entry);

    if (!matched) {
      unassignedEntries.push(entry);
      unassignedNet += entry.type === 'income' ? amt : -amt;
      return;
    }

    const bucket = map.get(matched.id)!;
    if (entry.type === 'income') {
      bucket.totalIncomes += amt;
      bucket.realBalance += amt;
    } else {
      bucket.totalExpenses += amt;
      bucket.realBalance -= amt;
    }
    bucket.movementCount += 1;
    bucket.movements.push({
      id: entry.id || `entry-${idx}`,
      timestamp: entry.timestamp,
      kind: entry.type,
      description: entry.description,
      category: entry.category,
      amount: entry.type === 'income' ? amt : -amt,
      reference: entry.paymentReference,
      paymentMethod: entry.paymentMethod
    });
  });

  // 2. Apply internal transfers between accounts (does NOT alter P&L)
  transfers.forEach(tr => {
    const amt = Number(tr.amount || 0);
    const fee = Number(tr.commission || 0);
    const netReceived = Math.max(0, amt - fee);

    const fromBucket = map.get(tr.fromAccountId);
    if (fromBucket) {
      fromBucket.totalTransfersOut += amt;
      fromBucket.realBalance -= amt;
      fromBucket.movementCount += 1;
      fromBucket.movements.push({
        id: `tr-out-${tr.id}`,
        timestamp: tr.timestamp,
        kind: 'transfer_out',
        description: `Transferencia a ${tr.toAccountName}${tr.note ? ` · ${tr.note}` : ''}`,
        category: 'Transferencia Interna',
        amount: -amt,
        reference: tr.reference
      });
    }

    const toBucket = map.get(tr.toAccountId);
    if (toBucket) {
      toBucket.totalTransfersIn += netReceived;
      toBucket.realBalance += netReceived;
      toBucket.movementCount += 1;
      toBucket.movements.push({
        id: `tr-in-${tr.id}`,
        timestamp: tr.timestamp,
        kind: 'transfer_in',
        description: `Recibido de ${tr.fromAccountName}${fee > 0 ? ` (comisión -${fee.toFixed(2)})` : ''}${tr.note ? ` · ${tr.note}` : ''}`,
        category: 'Transferencia Interna',
        amount: netReceived,
        reference: tr.reference
      });
    }
  });

  // Sort movements newest first
  const computedAccounts = Array.from(map.values()).map(acc => ({
    ...acc,
    movements: acc.movements.sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    )
  }));

  const totalLiquidBalance = computedAccounts.reduce((sum, a) => sum + a.realBalance, 0);

  return {
    computedAccounts,
    totalLiquidBalance,
    unassignedEntries,
    unassignedNet
  };
}
