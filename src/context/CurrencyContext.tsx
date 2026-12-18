import React, { createContext, useContext, useState, useEffect, useMemo, ReactNode } from 'react';
import { doc, onSnapshot, setDoc, updateDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { CurrencyCode, ExchangeRateInfo, AppCurrencyRates } from '../types';

export const DEFAULT_RATES: AppCurrencyRates = {
  USD: {
    code: 'USD',
    name: 'BCV Dólar',
    symbol: '$',
    rate: 874.73,
    source: 'BCV Oficial',
    lastUpdated: new Date().toISOString()
  },
  EUR: {
    code: 'EUR',
    name: 'BCV Euro',
    symbol: '€',
    rate: 979.08,
    source: 'BCV Oficial',
    lastUpdated: new Date().toISOString()
  },
  USDT: {
    code: 'USDT',
    name: 'USDT Cripto / Paralelo',
    symbol: 'USDT',
    rate: 1017.00,
    source: 'Binance P2P / Mercado',
    lastUpdated: new Date().toISOString()
  }
};

interface CurrencyContextValue {
  activeCurrency: CurrencyCode;
  setActiveCurrency: (code: CurrencyCode) => Promise<void>;
  rates: AppCurrencyRates;
  currentRate: ExchangeRateInfo;
  currentRateBs: number;
  currencySymbol: string;
  copRate: number;
  isSyncing: boolean;
  ratesLoaded: boolean;
  lastSynced: string | null;
  refreshRates: (saveToFirestore?: boolean) => Promise<boolean>;
  updateManualRate: (code: CurrencyCode, rate: number) => Promise<void>;
  updateCopRate: (rate: number) => Promise<void>;
  convert: (amountUSD: number) => number;
  toBolivares: (amountUSD: number) => number;
  toCOP: (amountActive: number) => number;
  formatPrice: (amountUSD: number) => string;
  formatActive: (amountInActive: number) => string;
  formatBs: (amountBs: number) => string;
  formatCOP: (amountCOP: number) => string;
  formatWithBs: (amountUSD: number) => string;
}

const CurrencyContext = createContext<CurrencyContextValue | null>(null);

export function CurrencyProvider({ children }: { children: ReactNode }) {
  const [activeCurrency, setActiveCurrencyState] = useState<CurrencyCode>(() => {
    return (localStorage.getItem('resto_active_currency') as CurrencyCode) || 'USD';
  });
  const [rates, setRates] = useState<AppCurrencyRates>(() => {
    try {
      const raw = localStorage.getItem('resto_cached_rates');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.USD?.rate > 0 && parsed?.EUR?.rate > 0 && parsed?.USDT?.rate > 0) {
          return {
            USD: { ...DEFAULT_RATES.USD, ...parsed.USD },
            EUR: { ...DEFAULT_RATES.EUR, ...parsed.EUR },
            USDT: { ...DEFAULT_RATES.USDT, ...parsed.USDT },
          };
        }
      }
      const single = Number(localStorage.getItem('resto_exchange_rate'));
      const savedCurr = (localStorage.getItem('resto_active_currency') as CurrencyCode) || 'USD';
      if (Number.isFinite(single) && single > 0 && ['USD', 'EUR', 'USDT'].includes(savedCurr)) {
        return {
          ...DEFAULT_RATES,
          [savedCurr]: { ...DEFAULT_RATES[savedCurr], rate: single },
        };
      }
    } catch {
      // Ignore malformed cache
    }
    return DEFAULT_RATES;
  });
  const [copRate, setCopRate] = useState<number>(() => {
    const saved = Number(localStorage.getItem('resto_cop_rate'));
    return saved > 0 ? saved : 4000;
  });
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [ratesLoaded, setRatesLoaded] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem('resto_cached_rates');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.USD?.rate > 0 && parsed?.EUR?.rate > 0 && parsed?.USDT?.rate > 0) {
          return true;
        }
      }
      const single = Number(localStorage.getItem('resto_exchange_rate'));
      if (Number.isFinite(single) && single > 0) return true;
    } catch {
      // ignore
    }
    return false;
  });
  const [lastSynced, setLastSynced] = useState<string | null>(null);

  const hasPersistedRateRef = React.useRef<boolean>(false);
  const hasFirestoreSnapshotRef = React.useRef<boolean>(false);
  const pendingLiveRatesRef = React.useRef<AppCurrencyRates | null>(null);

  // 1. Listen to Firestore settings/general for live sync across all devices
  useEffect(() => {
    const unsub = onSnapshot(doc(db, 'settings', 'general'), (docSnap) => {
      hasFirestoreSnapshotRef.current = true;
      setRatesLoaded(true);
      let foundPersistedRate = false;
      if (docSnap.exists()) {
        const data = docSnap.data();
        const savedCurr = localStorage.getItem('resto_active_currency') as CurrencyCode | null;
        const curr = (data.activeCurrency && ['USD', 'EUR', 'USDT'].includes(data.activeCurrency))
          ? (data.activeCurrency as CurrencyCode)
          : (savedCurr && ['USD', 'EUR', 'USDT'].includes(savedCurr) ? savedCurr : 'USD');

        if (data.activeCurrency && ['USD', 'EUR', 'USDT'].includes(data.activeCurrency)) {
          setActiveCurrencyState(curr);
          localStorage.setItem('resto_active_currency', curr);
        }

        const parsedGeneralRate = Number(data.exchangeRate);
        if (data.currencyRates || (Number.isFinite(parsedGeneralRate) && parsedGeneralRate > 0)) {
          foundPersistedRate = true;
          hasPersistedRateRef.current = true;
          pendingLiveRatesRef.current = null;
        }

        if (data.currencyRates) {
          setRates(prev => {
            const next: AppCurrencyRates = {
              USD: { ...prev.USD, ...(data.currencyRates.USD || {}) },
              EUR: { ...prev.EUR, ...(data.currencyRates.EUR || {}) },
              USDT: { ...prev.USDT, ...(data.currencyRates.USDT || {}) },
            };
            if (Number.isFinite(parsedGeneralRate) && parsedGeneralRate > 0) {
              next[curr] = { ...next[curr], rate: parsedGeneralRate };
            }
            try {
              localStorage.setItem('resto_cached_rates', JSON.stringify(next));
              localStorage.setItem('resto_exchange_rate', String(next[curr]?.rate || parsedGeneralRate));
            } catch {
              // ignore storage quota errors
            }
            return next;
          });
        } else if (Number.isFinite(parsedGeneralRate) && parsedGeneralRate > 0) {
          setRates(prev => {
            const next: AppCurrencyRates = {
              ...prev,
              [curr]: { ...prev[curr], rate: parsedGeneralRate }
            };
            try {
              localStorage.setItem('resto_cached_rates', JSON.stringify(next));
              localStorage.setItem('resto_exchange_rate', String(parsedGeneralRate));
            } catch {
              // ignore storage quota errors
            }
            return next;
          });
        }

        if (data.copRate !== undefined && Number(data.copRate) > 0) {
          const parsedCop = Number(data.copRate);
          setCopRate(parsedCop);
          localStorage.setItem('resto_cop_rate', String(parsedCop));
        }
      }
      if (!foundPersistedRate && pendingLiveRatesRef.current) {
        setRates(pendingLiveRatesRef.current);
        pendingLiveRatesRef.current = null;
      }
    }, (err) => {
      hasFirestoreSnapshotRef.current = true;
      if (!hasPersistedRateRef.current && pendingLiveRatesRef.current) {
        setRates(pendingLiveRatesRef.current);
        pendingLiveRatesRef.current = null;
      }
      setRatesLoaded(true);
      console.warn('[CurrencyContext] Error escuchando settings/general:', err);
    });

    return () => unsub();
  }, []);

  // 2. Fetch live rates with multi-layer fallback (Server Route -> Direct Public API -> Cached/Default)
  const refreshRates = async (saveToFirestore = false): Promise<boolean> => {
    setIsSyncing(true);
    let resolvedRates: AppCurrencyRates | null = null;

    // Strategy 1: Attempt to fetch from local server endpoint
    try {
      const url = saveToFirestore ? '/api/exchange-rates?force=true' : '/api/exchange-rates';
      const res = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(3500)
      });
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const data = await res.json();
        if (data && data.success && data.rates) {
          resolvedRates = {
            USD: { ...DEFAULT_RATES.USD, ...data.rates.USD },
            EUR: { ...DEFAULT_RATES.EUR, ...data.rates.EUR },
            USDT: { ...DEFAULT_RATES.USDT, ...data.rates.USDT },
          };
        }
      }
    } catch {
      // Server endpoint not ready, timed out, or unavailable; proceed to Strategy 2
    }

    // Strategy 2: Direct public CORS-enabled API fallback (ve.dolarapi.com)
    if (!resolvedRates) {
      try {
        const [dRes, eRes] = await Promise.allSettled([
          fetch('https://ve.dolarapi.com/v1/dolares', { signal: AbortSignal.timeout(3000) }),
          fetch('https://ve.dolarapi.com/v1/euros', { signal: AbortSignal.timeout(3000) })
        ]);

        let bcvUSD = DEFAULT_RATES.USD.rate;
        let paraleloUSDT = DEFAULT_RATES.USDT.rate;
        let bcvEUR = DEFAULT_RATES.EUR.rate;
        let updatedTime = new Date().toISOString();

        if (dRes.status === 'fulfilled' && dRes.value.ok) {
          try {
            const ct = dRes.value.headers.get('content-type') || '';
            if (ct.includes('application/json')) {
              const dData = await dRes.value.json();
              if (Array.isArray(dData)) {
                const oficial = dData.find((d: any) => d.fuente === 'oficial') || dData[0];
                const paralelo = dData.find((d: any) => d.fuente === 'paralelo');
                if (oficial && typeof oficial.promedio === 'number' && oficial.promedio > 0) {
                  bcvUSD = Math.round(oficial.promedio * 100) / 100;
                  updatedTime = oficial.fechaActualizacion || updatedTime;
                }
                if (paralelo && typeof paralelo.promedio === 'number' && paralelo.promedio > 0) {
                  paraleloUSDT = Math.round(paralelo.promedio * 100) / 100;
                }
              }
            }
          } catch {
            // Ignore JSON parse error from third-party endpoint
          }
        }

        if (eRes.status === 'fulfilled' && eRes.value.ok) {
          try {
            const ct = eRes.value.headers.get('content-type') || '';
            if (ct.includes('application/json')) {
              const eData = await eRes.value.json();
              if (Array.isArray(eData)) {
                const oficial = eData.find((e: any) => e.fuente === 'oficial') || eData[0];
                if (oficial && typeof oficial.promedio === 'number' && oficial.promedio > 0) {
                  bcvEUR = Math.round(oficial.promedio * 100) / 100;
                }
              }
            }
          } catch {
            // Ignore JSON parse error from third-party endpoint
          }
        }

        resolvedRates = {
          USD: { ...DEFAULT_RATES.USD, rate: bcvUSD, lastUpdated: updatedTime },
          EUR: { ...DEFAULT_RATES.EUR, rate: bcvEUR, lastUpdated: updatedTime },
          USDT: { ...DEFAULT_RATES.USDT, rate: paraleloUSDT, lastUpdated: updatedTime },
        };
      } catch {
        // Fallback to existing or default rates
      }
    }

    if (resolvedRates) {
      setLastSynced(new Date().toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));

      // Never flash live API rates over the persisted Firestore rate during reload.
      // Only apply background fetch after Firestore confirms no rate is persisted yet,
      // or when Admin explicitly saves live rates to Firestore.
      if (saveToFirestore) {
        pendingLiveRatesRef.current = null;
        setRates(resolvedRates);
      } else if (hasFirestoreSnapshotRef.current && !hasPersistedRateRef.current) {
        setRates(resolvedRates);
      } else if (!hasFirestoreSnapshotRef.current) {
        pendingLiveRatesRef.current = resolvedRates;
      }

      if (saveToFirestore) {
        hasPersistedRateRef.current = true;
        try {
          const activeRate = resolvedRates[activeCurrency]?.rate || resolvedRates.USD.rate;
          await setDoc(doc(db, 'settings', 'general'), {
            activeCurrency,
            exchangeRate: activeRate,
            currencyRates: resolvedRates,
            ratesLastSynced: new Date().toISOString()
          }, { merge: true });
        } catch {}
      }

      setIsSyncing(false);
      return true;
    }

    setIsSyncing(false);
    return false;
  };

  useEffect(() => {
    // Background fetch for reference only, never overwrite Admin Firestore configuration
    refreshRates(false);
    const interval = setInterval(() => refreshRates(false), 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  // 3. Change active currency and update Firestore
  const setActiveCurrency = async (code: CurrencyCode) => {
    setActiveCurrencyState(code);
    localStorage.setItem('resto_active_currency', code);

    const selectedRate = rates[code]?.rate || DEFAULT_RATES[code].rate;
    try {
      await updateDoc(doc(db, 'settings', 'general'), {
        activeCurrency: code,
        exchangeRate: selectedRate
      });
    } catch (err) {
      // In case doc doesn't exist yet
      try {
        await setDoc(doc(db, 'settings', 'general'), {
          activeCurrency: code,
          exchangeRate: selectedRate,
          currencyRates: rates
        }, { merge: true });
      } catch (e) {
        console.warn('Failed to update Firestore currency setting:', e);
      }
    }
  };

  // 4. Update manual rate override
  const updateManualRate = async (code: CurrencyCode, rateVal: number) => {
    const validRate = Math.max(0.01, rateVal);
    const updatedRates: AppCurrencyRates = {
      ...rates,
      [code]: {
        ...rates[code],
        rate: validRate,
        source: 'Manual / Restaurante',
        lastUpdated: new Date().toISOString()
      }
    };
    setRates(updatedRates);

    const activeRate = updatedRates[activeCurrency]?.rate || validRate;
    try {
      await setDoc(doc(db, 'settings', 'general'), {
        currencyRates: updatedRates,
        exchangeRate: activeRate
      }, { merge: true });
    } catch (err) {
      console.error('Error saving manual rate:', err);
    }
  };

  // 4b. Update manual Colombian Peso (COP) rate (COP per 1 unit of activeCurrency)
  const updateCopRate = async (rateVal: number) => {
    const validRate = Math.max(1, Math.round(Number(rateVal) * 100) / 100);
    setCopRate(validRate);
    localStorage.setItem('resto_cop_rate', String(validRate));
    try {
      await setDoc(doc(db, 'settings', 'general'), {
        copRate: validRate,
        copRateUpdatedAt: new Date().toISOString()
      }, { merge: true });
    } catch (err) {
      console.error('Error saving manual COP rate:', err);
    }
  };

  // 5. Calculations based on active currency
  const currentRate = rates[activeCurrency] || DEFAULT_RATES[activeCurrency];
  const currentRateBs = currentRate.rate;
  const currencySymbol = currentRate.symbol;

  /**
   * Returns amount in the active currency (1:1 reference)
   */
  const convert = (amount: number): number => {
    if (!amount || isNaN(amount)) return 0;
    return Number(amount);
  };

  /**
   * Calculates the exact Bolívares equivalent using the active rate (amount * active rate)
   */
  const toBolivares = (amount: number): number => {
    if (!amount || isNaN(amount)) return 0;
    return Number(amount) * currentRateBs;
  };

  /**
   * Calculates the Colombian Pesos equivalent using the manual COP rate (amount * copRate)
   */
  const toCOP = (amount: number): number => {
    if (!amount || isNaN(amount)) return 0;
    return Number(amount) * copRate;
  };

  /**
   * Formats an amount using the active currency symbol:
   * USD -> "$10.00"
   * EUR -> "10.00 €"
   * USDT -> "10.00 USDT"
   */
  const formatPrice = (amount: number): string => {
    return formatActive(amount);
  };

  /**
   * Formats an amount that is in the active currency:
   * USD -> "$10.00"
   * EUR -> "10.00 €"
   * USDT -> "10.00 USDT"
   */
  const formatActive = (amountInActive: number): string => {
    const val = Number(amountInActive) || 0;
    if (activeCurrency === 'USD') {
      return `$${val.toFixed(2)}`;
    }
    if (activeCurrency === 'EUR') {
      return `${val.toFixed(2)} €`;
    }
    if (activeCurrency === 'USDT') {
      return `${val.toFixed(2)} USDT`;
    }
    return `${currencySymbol}${val.toFixed(2)}`;
  };

  /**
   * Formats an amount in Bolívares:
   * "Bs. 9,790.80"
   */
  const formatBs = (amountBs: number): string => {
    const val = Number(amountBs) || 0;
    return `Bs. ${val.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  /**
   * Formats an amount in Colombian Pesos:
   * "$40.000 COP"
   */
  const formatCOP = (amountCOP: number): string => {
    const val = Math.round(Number(amountCOP) || 0);
    return `$${val.toLocaleString('es-CO', { maximumFractionDigits: 0 })} COP`;
  };

  /**
   * Formats amount with active currency and Bolívares equivalent:
   * USD -> "$10.00 (Bs. 8,747.30)"
   * EUR -> "10.00 € (Bs. 9,790.80)"
   * USDT -> "10.00 USDT (Bs. 10,170.00)"
   */
  const formatWithBs = (amount: number): string => {
    const priceStr = formatPrice(amount);
    const bsStr = formatBs(toBolivares(amount));
    return `${priceStr} (${bsStr})`;
  };

  const value = useMemo<CurrencyContextValue>(() => ({
    activeCurrency,
    setActiveCurrency,
    rates,
    currentRate,
    currentRateBs,
    currencySymbol,
    copRate,
    isSyncing,
    ratesLoaded,
    lastSynced,
    refreshRates,
    updateManualRate,
    updateCopRate,
    convert,
    toBolivares,
    toCOP,
    formatPrice,
    formatActive,
    formatBs,
    formatCOP,
    formatWithBs
  }), [activeCurrency, rates, copRate, isSyncing, ratesLoaded, lastSynced]);

  return (
    <CurrencyContext.Provider value={value}>
      {children}
    </CurrencyContext.Provider>
  );
}

export function useCurrency(): CurrencyContextValue {
  const context = useContext(CurrencyContext);
  if (!context) {
    throw new Error('useCurrency must be used within a CurrencyProvider');
  }
  return context;
}
