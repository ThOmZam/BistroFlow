import { collection, doc, getDocs, runTransaction, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import {
  FinanceAccount,
  findAccountForEntry,
  getDefaultFinanceAccounts,
  normalizeMethodCode
} from './financeAccounts';

export type ChangeCurrency = 'USD' | 'Bs' | 'COP';
export type ChangeMethod =
  | 'efectivo_usd'
  | 'efectivo_bs'
  | 'pago_movil_vuelto'
  | 'pesos_cop'
  | 'transferencia_vuelto'
  | 'custom_vuelto'
  | 'abono_cliente';

export interface VueltoPagoMovilDetails {
  phone?: string;
  bank?: string;
  idNumber?: string;
  reference?: string;
}

export interface VueltoDetails {
  cashReceivedUSD: number;
  cashReceivedBs?: number;
  cashReceivedCOP?: number;
  changeGivenUSD: number;
  changeGivenBs: number;
  changeGivenCOP: number;
  changeCurrency: ChangeCurrency;
  changeMethod: ChangeMethod;
  exchangeRateUsed: number;
  copRateUsed: number;
  vueltoPagoMovilDetails?: VueltoPagoMovilDetails | null;
  receivedFinanceAccountId?: string;
  receivedFinanceAccountName?: string;
  changeFinanceAccountId?: string;
  changeFinanceAccountName?: string;
  changePaymentMethodId?: string;
  changePaymentMethodName?: string;
  abonoClientId?: string;
  abonoClientName?: string;
  abonoAmountUSD?: number;
}

export function getChangeMethodLabel(
  method?: string,
  activeCurrency = 'USD',
  customLabel?: string
): string {
  switch (method) {
    case 'efectivo_usd':
      return `Efectivo (${activeCurrency})`;
    case 'efectivo_bs':
      return 'Efectivo Bolívares (Bs.)';
    case 'pago_movil_vuelto':
      return 'Pago Móvil (Bs.)';
    case 'transferencia_vuelto':
      return 'Transferencia Bancaria (Bs.)';
    case 'pesos_cop':
      return 'Pesos Colombianos (COP)';
    case 'abono_cliente':
      return 'Abono a Cuenta Cliente (CRM)';
    case 'custom_vuelto':
      return customLabel || 'Método Registrado';
    default:
      return customLabel || method || `Efectivo (${activeCurrency})`;
  }
}

export function mapChangeMethodToFinanceCode(
  changeMethod?: string,
  changePaymentMethodId?: string
): string {
  if (changeMethod === 'abono_cliente') return '';
  if (changePaymentMethodId && changePaymentMethodId.trim()) {
    return normalizeMethodCode(changePaymentMethodId);
  }
  switch (changeMethod) {
    case 'efectivo_bs':
      return 'efectivo_bs';
    case 'pago_movil_vuelto':
      return 'pago_movil';
    case 'transferencia_vuelto':
      return 'bank_transfer';
    case 'pesos_cop':
      return 'pesos_cop';
    case 'efectivo_usd':
    default:
      return 'cash';
  }
}

export function buildVueltoDetails(params: {
  paymentMethod: string;
  methodCurrency?: string;
  totalUSD: number;
  cashReceivedUSD?: number;
  cashReceivedBs?: number;
  cashReceivedCOP?: number;
  changeCurrency: ChangeCurrency;
  changeMethod: ChangeMethod;
  exchangeRate: number;
  copRate: number;
  vueltoPagoMovilDetails?: VueltoPagoMovilDetails | null;
  receivedFinanceAccountId?: string;
  receivedFinanceAccountName?: string;
  changeFinanceAccountId?: string;
  changeFinanceAccountName?: string;
  changePaymentMethodId?: string;
  changePaymentMethodName?: string;
  abonoClientId?: string;
  abonoClientName?: string;
}): VueltoDetails | null {
  const {
    paymentMethod,
    methodCurrency,
    totalUSD,
    cashReceivedUSD = 0,
    cashReceivedBs = 0,
    cashReceivedCOP = 0,
    changeCurrency,
    changeMethod,
    exchangeRate,
    copRate,
    vueltoPagoMovilDetails,
    receivedFinanceAccountId,
    receivedFinanceAccountName,
    changeFinanceAccountId,
    changeFinanceAccountName,
    changePaymentMethodId,
    changePaymentMethodName,
    abonoClientId,
    abonoClientName
  } = params;

  const safeRate = exchangeRate > 0 ? exchangeRate : 1;
  const safeCopRate = copRate > 0 ? copRate : 4000;
  const normReceived = normalizeMethodCode(paymentMethod);
  const currUpper = (methodCurrency || '').toUpperCase();

  let resolvedReceivedUSD = 0;
  let changeGivenUSD = 0;
  let changeGivenBs = 0;
  let changeGivenCOP = 0;

  if (normReceived === 'pesos_cop' || currUpper === 'COP') {
    const recCop = Math.round(Number(cashReceivedCOP) || 0);
    const totalCopDue = Math.round(totalUSD * safeCopRate);
    if (recCop <= totalCopDue) return null;
    const excessCop = recCop - totalCopDue;
    changeGivenCOP = excessCop;
    changeGivenUSD = excessCop / safeCopRate;
    changeGivenBs = changeGivenUSD * safeRate;
    resolvedReceivedUSD = recCop / safeCopRate;
  } else if (normReceived === 'efectivo_bs' || (currUpper === 'BS' && Number(cashReceivedBs) > 0)) {
    const recBs = Number(cashReceivedBs) || 0;
    const totalBsDue = totalUSD * safeRate;
    if (recBs <= totalBsDue + 0.01) return null;
    const excessBs = recBs - totalBsDue;
    changeGivenBs = excessBs;
    changeGivenUSD = excessBs / safeRate;
    changeGivenCOP = Math.round(changeGivenUSD * safeCopRate);
    resolvedReceivedUSD = recBs / safeRate;
  } else if (normReceived === 'cash' || Number(cashReceivedUSD) > 0) {
    const recUsd = Number(cashReceivedUSD) || 0;
    if (recUsd <= totalUSD + 0.005) return null;
    changeGivenUSD = recUsd - totalUSD;
    changeGivenBs = changeGivenUSD * safeRate;
    changeGivenCOP = Math.round(changeGivenUSD * safeCopRate);
    resolvedReceivedUSD = recUsd;
  } else {
    return null;
  }

  if (changeGivenUSD <= 0.005) return null;

  const isAbono = changeMethod === 'abono_cliente';

  return {
    cashReceivedUSD: Number(resolvedReceivedUSD.toFixed(4)),
    ...(cashReceivedBs > 0 ? { cashReceivedBs: Number(cashReceivedBs.toFixed(2)) } : {}),
    ...(cashReceivedCOP > 0 ? { cashReceivedCOP: Math.round(cashReceivedCOP) } : {}),
    changeGivenUSD: Number(changeGivenUSD.toFixed(4)),
    changeGivenBs: Number(changeGivenBs.toFixed(2)),
    changeGivenCOP: Math.round(changeGivenCOP),
    changeCurrency,
    changeMethod,
    exchangeRateUsed: safeRate,
    copRateUsed: safeCopRate,
    vueltoPagoMovilDetails:
      !isAbono && (changeMethod === 'pago_movil_vuelto' || changeMethod === 'transferencia_vuelto' || changeMethod === 'custom_vuelto')
        ? (vueltoPagoMovilDetails || null)
        : null,
    ...(receivedFinanceAccountId ? { receivedFinanceAccountId } : {}),
    ...(receivedFinanceAccountName ? { receivedFinanceAccountName } : {}),
    ...(!isAbono && changeFinanceAccountId ? { changeFinanceAccountId } : {}),
    ...(!isAbono && changeFinanceAccountName ? { changeFinanceAccountName } : {}),
    ...(changePaymentMethodId ? { changePaymentMethodId } : {}),
    ...(changePaymentMethodName ? { changePaymentMethodName } : {}),
    ...(isAbono && abonoClientId ? { abonoClientId } : {}),
    ...(isAbono && abonoClientName ? { abonoClientName } : {}),
    ...(isAbono ? { abonoAmountUSD: Number(changeGivenUSD.toFixed(2)) } : {})
  };
}

async function loadOrSeedFinanceAccounts(): Promise<FinanceAccount[]> {
  const accountsSnap = await getDocs(collection(db, 'finance_accounts'));
  let accountsList: FinanceAccount[] = accountsSnap.docs.map(
    d => ({ id: d.id, ...d.data() } as FinanceAccount)
  );

  if (accountsList.length === 0) {
    const defaults = getDefaultFinanceAccounts();
    const seeded: FinanceAccount[] = [];
    for (const def of defaults) {
      const key = def.linkedMethods?.[0] || def.name.toLowerCase().replace(/[^a-z0-9]/g, '_');
      const id = `default_${key}`;
      await setDoc(doc(db, 'finance_accounts', id), def, { merge: true });
      seeded.push({ id, ...def });
    }
    accountsList = seeded;
  }
  return accountsList;
}

export async function recordCrossCurrencyVuelto(params: {
  txId: string;
  sessionId: string;
  paymentMethod: string;
  totalUSD: number;
  vuelto: VueltoDetails | null;
  shiftId?: string | null;
  registeredBy: string;
  tableOrClientLabel: string;
  activeCurrency?: string;
}): Promise<{ transferred: boolean; shiftUpdated: boolean; abonoCredited?: boolean }> {
  const {
    txId,
    sessionId,
    paymentMethod,
    vuelto,
    shiftId,
    registeredBy,
    tableOrClientLabel,
    activeCurrency = 'USD'
  } = params;

  if (!txId || !vuelto || vuelto.changeGivenUSD <= 0.005) {
    return { transferred: false, shiftUpdated: false };
  }

  const timestamp = new Date().toISOString();
  const receivedNorm = normalizeMethodCode(paymentMethod);
  const round2 = (n: number) => Number(n.toFixed(2));

  // BRANCH A: Vuelto retained as CRM Customer Advance ("Abono a Cuenta Cliente")
  if (vuelto.changeMethod === 'abono_cliente') {
    const abonoClientId = vuelto.abonoClientId;
    const abonoClientName = vuelto.abonoClientName || tableOrClientLabel || 'Cliente';
    const abonoAmountUSD = round2(vuelto.abonoAmountUSD ?? vuelto.changeGivenUSD);
    let abonoCredited = false;
    let shiftUpdated = false;

    if (abonoClientId && abonoAmountUSD > 0) {
      try {
        const accountsList = await loadOrSeedFinanceAccounts();
        const receivedAccount =
          (vuelto.receivedFinanceAccountId
            ? accountsList.find(a => a.id === vuelto.receivedFinanceAccountId && a.isActive !== false)
            : undefined) ||
          findAccountForEntry(accountsList, {
            financeAccountId: vuelto.receivedFinanceAccountId,
            paymentMethod: receivedNorm || paymentMethod
          });

        const clientRef = doc(db, 'clients', abonoClientId);
        const abonoEntryRef = doc(db, 'finance_entries', `abono_${txId}`);
        const ledgerRef = doc(db, 'client_abono_ledger', `deposit_${txId}`);

        await runTransaction(db, async (tx) => {
          const existingEntry = await tx.get(abonoEntryRef);
          if (existingEntry.exists()) return;

          const clientSnap = await tx.get(clientRef);
          const currentCredit = Number(clientSnap.exists() ? (clientSnap.data()?.creditBalance || 0) : 0);
          const nextCredit = round2(currentCredit + abonoAmountUSD);

          if (clientSnap.exists()) {
            tx.update(clientRef, {
              creditBalance: nextCredit,
              lastCreditMovementAt: timestamp
            });
          }

          tx.set(abonoEntryRef, {
            type: 'income',
            category: 'Abono / Saldo a Favor Cliente',
            amount: abonoAmountUSD,
            currency: activeCurrency,
            exchangeRateUsed: vuelto.exchangeRateUsed,
            description: `Abono por vuelto a favor de ${abonoClientName} · ${tableOrClientLabel}`,
            timestamp,
            isFiscal: false,
            paymentMethod: receivedNorm || paymentMethod,
            ...(receivedAccount
              ? { financeAccountId: receivedAccount.id, financeAccountName: receivedAccount.name }
              : {}),
            clientId: abonoClientId,
            clientName: abonoClientName,
            sessionId,
            transactionId: txId,
            registeredBy,
            shiftId: shiftId || null
          });

          tx.set(ledgerRef, {
            clientId: abonoClientId,
            clientName: abonoClientName,
            type: 'deposit',
            amountUSD: abonoAmountUSD,
            balanceAfterUSD: nextCredit,
            sessionId,
            transactionId: txId,
            financeAccountId: receivedAccount?.id || null,
            financeAccountName: receivedAccount?.name || null,
            note: `Excedente dejado como abono · ${tableOrClientLabel}`,
            registeredBy,
            timestamp
          });
        });

        abonoCredited = true;
      } catch (err) {
        console.error('Error crediting customer abono in CRM & Finanzas:', err);
      }
    }

    // Add single 'in' drawer adjustment so expected physical drawer cash matches full received money ($20)
    if (shiftId && shiftId !== 'turn_principal' && abonoAmountUSD > 0) {
      try {
        await runTransaction(db, async (tx) => {
          const shiftRef = doc(db, 'cashShifts', shiftId);
          const shiftSnap = await tx.get(shiftRef);
          if (!shiftSnap.exists()) return;
          const shiftData = shiftSnap.data();
          if (shiftData?.status === 'closed') return;

          const existingMovements: any[] = Array.isArray(shiftData?.cashMovements)
            ? shiftData.cashMovements
            : [];
          if (existingMovements.some((m: any) => m?.vueltoTxId === txId)) return;

          const receivedDrawerMethod =
            receivedNorm === 'pesos_cop'
              ? 'pesos_cop'
              : receivedNorm === 'efectivo_bs'
                ? 'efectivo_bs'
                : 'efectivo_usd';

          const inMovement = {
            id: `vuelto_abono_in_${txId}`,
            vueltoTxId: txId,
            isVueltoAdjustment: true,
            type: 'in',
            category: 'Abono a Cuenta Cliente',
            amountUSD: abonoAmountUSD,
            amountBs: receivedDrawerMethod === 'efectivo_bs' ? round2(vuelto.changeGivenBs) : 0,
            ...(receivedDrawerMethod === 'pesos_cop'
              ? { amountCOP: Math.round(vuelto.changeGivenCOP), copRateUsed: vuelto.copRateUsed }
              : {}),
            currency:
              receivedDrawerMethod === 'pesos_cop'
                ? 'COP'
                : receivedDrawerMethod === 'efectivo_bs'
                  ? 'Bs'
                  : 'USD',
            paymentMethod: receivedDrawerMethod,
            reason: `Abono a favor de ${abonoClientName} retenido en caja · ${tableOrClientLabel}`,
            timestamp,
            registeredBy
          };

          tx.update(shiftRef, {
            cashMovements: [...existingMovements, inMovement]
          });
          shiftUpdated = true;
        });
      } catch (err) {
        console.error('Error recording abono cash shift movement:', err);
      }
    }

    return { transferred: false, shiftUpdated, abonoCredited };
  }

  // BRANCH B: Physical or Electronic Vuelto delivered from a registered bank/caja
  const changeNorm = mapChangeMethodToFinanceCode(vuelto.changeMethod, vuelto.changePaymentMethodId);
  const changeLabel = getChangeMethodLabel(
    vuelto.changeMethod,
    activeCurrency,
    vuelto.changePaymentMethodName
  );
  let transferred = false;
  let shiftUpdated = false;

  try {
    const accountsList = await loadOrSeedFinanceAccounts();

    const receivedAccount =
      (vuelto.receivedFinanceAccountId
        ? accountsList.find(a => a.id === vuelto.receivedFinanceAccountId && a.isActive !== false)
        : undefined) ||
      findAccountForEntry(accountsList, {
        financeAccountId: vuelto.receivedFinanceAccountId,
        paymentMethod: receivedNorm || paymentMethod
      });

    const changeAccount =
      (vuelto.changeFinanceAccountId
        ? accountsList.find(a => a.id === vuelto.changeFinanceAccountId && a.isActive !== false)
        : undefined) ||
      findAccountForEntry(accountsList, {
        financeAccountId: vuelto.changeFinanceAccountId,
        paymentMethod: changeNorm
      });

    if (receivedAccount && changeAccount && receivedAccount.id !== changeAccount.id) {
      const refText = vuelto.vueltoPagoMovilDetails?.reference?.trim() || '';
      const transferId = `vuelto_${txId}`;
      await setDoc(doc(db, 'account_transfers', transferId), {
        fromAccountId: changeAccount.id,
        fromAccountName: changeAccount.name,
        toAccountId: receivedAccount.id,
        toAccountName: receivedAccount.name,
        amount: Number(vuelto.changeGivenUSD.toFixed(4)),
        amountBs: Number(vuelto.changeGivenBs.toFixed(2)),
        amountCOP: Math.round(vuelto.changeGivenCOP),
        commission: 0,
        exchangeRateUsed: vuelto.exchangeRateUsed,
        copRateUsed: vuelto.copRateUsed,
        currencyAtTransfer: activeCurrency,
        reference: refText,
        note: `Salida por vuelto (${changeLabel}) · ${tableOrClientLabel}`,
        isVueltoTransfer: true,
        vueltoChangeMethod: vuelto.changeMethod,
        changePaymentMethodId: vuelto.changePaymentMethodId || null,
        sessionId,
        transactionId: txId,
        timestamp
      });
      transferred = true;
    }
  } catch (err) {
    console.error('Error recording cross-currency vuelto account transfer:', err);
  }

  // Update Active Cash Shift Drawer when incoming drawer differs from outgoing vuelto method
  const receivedDrawerMethod =
    receivedNorm === 'pesos_cop'
      ? 'pesos_cop'
      : receivedNorm === 'efectivo_bs'
        ? 'efectivo_bs'
        : 'efectivo_usd';

  const outDrawerMethod =
    vuelto.changeMethod === 'pesos_cop'
      ? 'pesos_cop'
      : vuelto.changeMethod === 'efectivo_bs'
        ? 'efectivo_bs'
        : vuelto.changeMethod === 'pago_movil_vuelto'
          ? 'pago_movil_vuelto'
          : vuelto.changeMethod === 'transferencia_vuelto'
            ? 'transferencia_vuelto'
            : vuelto.changeMethod === 'custom_vuelto'
              ? (vuelto.changePaymentMethodId || 'custom_vuelto')
              : 'efectivo_usd';

  const needsDrawerAdjustment =
    receivedDrawerMethod !== outDrawerMethod ||
    (vuelto.receivedFinanceAccountId &&
      vuelto.changeFinanceAccountId &&
      vuelto.receivedFinanceAccountId !== vuelto.changeFinanceAccountId);

  if (shiftId && shiftId !== 'turn_principal' && needsDrawerAdjustment) {
    try {
      await runTransaction(db, async (tx) => {
        const shiftRef = doc(db, 'cashShifts', shiftId);
        const shiftSnap = await tx.get(shiftRef);
        if (!shiftSnap.exists()) return;
        const shiftData = shiftSnap.data();
        if (shiftData?.status === 'closed') return;

        const existingMovements: any[] = Array.isArray(shiftData?.cashMovements)
          ? shiftData.cashMovements
          : [];
        if (existingMovements.some((m: any) => m?.vueltoTxId === txId)) {
          return;
        }

        const inMovement = {
          id: `vuelto_in_${txId}`,
          vueltoTxId: txId,
          isVueltoAdjustment: true,
          type: 'in',
          category: 'Ingreso Excedente por Vuelto',
          amountUSD: round2(vuelto.changeGivenUSD),
          amountBs: receivedDrawerMethod === 'efectivo_bs' ? round2(vuelto.changeGivenBs) : 0,
          ...(receivedDrawerMethod === 'pesos_cop'
            ? { amountCOP: Math.round(vuelto.changeGivenCOP), copRateUsed: vuelto.copRateUsed }
            : {}),
          currency:
            receivedDrawerMethod === 'pesos_cop'
              ? 'COP'
              : receivedDrawerMethod === 'efectivo_bs'
                ? 'Bs'
                : 'USD',
          paymentMethod: receivedDrawerMethod,
          ...(vuelto.receivedFinanceAccountName ? { financeAccountName: vuelto.receivedFinanceAccountName } : {}),
          reason: `Retenido en gaveta por vuelto en ${changeLabel} · ${tableOrClientLabel}`,
          timestamp,
          registeredBy
        };

        const pmRef = vuelto.vueltoPagoMovilDetails?.reference?.trim();
        const pmPhone = vuelto.vueltoPagoMovilDetails?.phone?.trim();
        const acctLabel = vuelto.changeFinanceAccountName ? `${vuelto.changeFinanceAccountName}` : '';
        const pmDetailSuffix = [acctLabel, pmPhone, pmRef ? `Ref ${pmRef}` : ''].filter(Boolean).join(' · ');

        const outIsBs =
          vuelto.changeCurrency === 'Bs' ||
          outDrawerMethod === 'efectivo_bs' ||
          outDrawerMethod === 'pago_movil_vuelto' ||
          outDrawerMethod === 'transferencia_vuelto';

        const outMovement = {
          id: `vuelto_out_${txId}`,
          vueltoTxId: txId,
          isVueltoAdjustment: true,
          type: 'out',
          category: 'Salida por Vuelto',
          amountUSD: round2(vuelto.changeGivenUSD),
          amountBs: outIsBs ? round2(vuelto.changeGivenBs) : 0,
          ...(outDrawerMethod === 'pesos_cop'
            ? { amountCOP: Math.round(vuelto.changeGivenCOP), copRateUsed: vuelto.copRateUsed }
            : {}),
          currency:
            outDrawerMethod === 'pesos_cop'
              ? 'COP'
              : outIsBs
                ? 'Bs'
                : 'USD',
          paymentMethod: outDrawerMethod,
          ...(vuelto.changeFinanceAccountName ? { financeAccountName: vuelto.changeFinanceAccountName } : {}),
          reason: `Salida por vuelto (${changeLabel})${pmDetailSuffix ? ` [${pmDetailSuffix}]` : ''} · ${tableOrClientLabel}`,
          ...(vuelto.vueltoPagoMovilDetails ? { vueltoDetails: vuelto.vueltoPagoMovilDetails } : {}),
          timestamp,
          registeredBy
        };

        tx.update(shiftRef, {
          cashMovements: [...existingMovements, inMovement, outMovement]
        });
        shiftUpdated = true;
      });
    } catch (err) {
      console.error('Error recording cross-currency vuelto shift movement:', err);
    }
  }

  return { transferred, shiftUpdated };
}

export async function redeemClientAbono(params: {
  clientId: string;
  clientName?: string;
  amountUSD: number;
  txId: string;
  sessionId: string;
  registeredBy: string;
  tableOrClientLabel: string;
}): Promise<{ redeemed: boolean; newBalance: number }> {
  const { clientId, clientName, amountUSD, txId, sessionId, registeredBy, tableOrClientLabel } = params;
  const amountToDeduct = Number(amountUSD.toFixed(2));
  if (!clientId || amountToDeduct <= 0 || !txId) {
    throw new Error('Datos inválidos para redimir saldo a favor.');
  }

  const clientRef = doc(db, 'clients', clientId);
  const ledgerRef = doc(db, 'client_abono_ledger', `redeem_${txId}`);
  const timestamp = new Date().toISOString();

  let resultingBalance = 0;
  await runTransaction(db, async (tx) => {
    const existingLedger = await tx.get(ledgerRef);
    const clientSnap = await tx.get(clientRef);
    if (!clientSnap.exists()) {
      throw new Error('Cliente CRM no encontrado.');
    }

    const currentCredit = Number(clientSnap.data()?.creditBalance || 0);
    if (existingLedger.exists()) {
      resultingBalance = currentCredit;
      return;
    }

    if (currentCredit + 0.01 < amountToDeduct) {
      throw new Error(
        `Saldo a favor insuficiente ($${currentCredit.toFixed(2)} disponibles vs $${amountToDeduct.toFixed(2)} requeridos).`
      );
    }

    const actualDeduction = Math.min(currentCredit, amountToDeduct);
    const nextCredit = Math.max(0, Number((currentCredit - actualDeduction).toFixed(2)));
    resultingBalance = nextCredit;

    tx.update(clientRef, {
      creditBalance: nextCredit,
      lastCreditMovementAt: timestamp
    });

    tx.set(ledgerRef, {
      clientId,
      clientName: clientName || clientSnap.data()?.name || 'Cliente',
      type: 'redeem',
      amountUSD: Number(actualDeduction.toFixed(2)),
      balanceAfterUSD: nextCredit,
      sessionId,
      transactionId: txId,
      note: `Pago con Saldo a Favor · ${tableOrClientLabel}`,
      registeredBy,
      timestamp
    });
  });

  return { redeemed: true, newBalance: resultingBalance };
}

