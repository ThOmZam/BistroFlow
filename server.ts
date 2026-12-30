import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { initializeApp, getApps } from 'firebase/app';
import { getFirestore, collection, getDocs, addDoc, query, where } from 'firebase/firestore';
import {
  fetchRestaurantSettings,
  fetchSafeExternalImage,
  getRequestOrigin,
  buildSeoPayload,
  injectMetaTagsIntoHtml,
  parseDataImageUri,
  renderFallbackSvgLogo,
} from './api/_seo-helper.js';

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // API Routes
  app.get('/api/health', (req, res) => {
    res.json({ 
      status: 'ok', 
      timestamp: new Date().toISOString(),
      version: '1.0.0',
      system: 'RestoFlow OS' 
    });
  });

  // Rates in-memory cache and fetcher (pyDolarVenezuela / BCV / Binance P2P)
  interface RateInfo {
    code: 'USD' | 'EUR' | 'USDT';
    name: string;
    symbol: string;
    rate: number;
    source: string;
    lastUpdated: string;
  }

  interface LiveRates {
    USD: RateInfo;
    EUR: RateInfo;
    USDT: RateInfo;
  }

  let cachedRates: LiveRates = {
    USD: { code: 'USD', name: 'BCV Dólar', symbol: '$', rate: 874.73, source: 'BCV Oficial', lastUpdated: new Date().toISOString() },
    EUR: { code: 'EUR', name: 'BCV Euro', symbol: '€', rate: 979.08, source: 'BCV Oficial', lastUpdated: new Date().toISOString() },
    USDT: { code: 'USDT', name: 'USDT Cripto (Binance P2P)', symbol: 'USDT', rate: 1017.00, source: 'Binance P2P / Mercado', lastUpdated: new Date().toISOString() }
  };
  let lastRatesFetchTime = 0;
  const RATES_CACHE_TTL = 60 * 1000; // 1 minute

  async function fetchLiveExchangeRates(force = false): Promise<LiveRates> {
    if (!force && Date.now() - lastRatesFetchTime < RATES_CACHE_TTL) {
      return cachedRates;
    }

    try {
      // Fetch official and parallel rates concurrently in parallel (fast: ~50-200ms)
      const [dRes, eRes] = await Promise.allSettled([
        fetch('https://ve.dolarapi.com/v1/dolares', { signal: AbortSignal.timeout(2500) }),
        fetch('https://ve.dolarapi.com/v1/euros', { signal: AbortSignal.timeout(2500) })
      ]);

      if (dRes.status === 'fulfilled' && dRes.value.ok) {
        try {
          const dData: any = await dRes.value.json();
          if (Array.isArray(dData)) {
            const oficial = dData.find((d: any) => d.fuente === 'oficial') || dData[0];
            const paralelo = dData.find((d: any) => d.fuente === 'paralelo');
            if (oficial && typeof oficial.promedio === 'number' && oficial.promedio > 0) {
              cachedRates.USD.rate = Math.round(oficial.promedio * 100) / 100;
              cachedRates.USD.lastUpdated = oficial.fechaActualizacion || new Date().toISOString();
            }
            if (paralelo && typeof paralelo.promedio === 'number' && paralelo.promedio > 0) {
              cachedRates.USDT.rate = Math.round(paralelo.promedio * 100) / 100;
              cachedRates.USDT.lastUpdated = paralelo.fechaActualizacion || new Date().toISOString();
            }
          }
        } catch {}
      }

      if (eRes.status === 'fulfilled' && eRes.value.ok) {
        try {
          const eData: any = await eRes.value.json();
          if (Array.isArray(eData)) {
            const oficial = eData.find((e: any) => e.fuente === 'oficial') || eData[0];
            if (oficial && typeof oficial.promedio === 'number' && oficial.promedio > 0) {
              cachedRates.EUR.rate = Math.round(oficial.promedio * 100) / 100;
              cachedRates.EUR.lastUpdated = oficial.fechaActualizacion || new Date().toISOString();
            }
          }
        } catch {}
      }

      lastRatesFetchTime = Date.now();
    } catch (e: any) {
      // In case of timeout or network glitch, smoothly retain cachedRates
    }

    return cachedRates;
  }

  // GET /api/exchange-rates
  app.get('/api/exchange-rates', async (req, res) => {
    try {
      const rates = await fetchLiveExchangeRates(req.query.force === 'true');
      res.json({
        success: true,
        rates,
        lastUpdated: new Date().toISOString()
      });
    } catch {
      res.json({
        success: true,
        rates: cachedRates,
        lastUpdated: cachedRates.USD.lastUpdated || new Date().toISOString()
      });
    }
  });

  // POST /api/exchange-rates/refresh
  app.post('/api/exchange-rates/refresh', async (req, res) => {
    try {
      const rates = await fetchLiveExchangeRates(true);
      res.json({
        success: true,
        rates,
        lastUpdated: new Date().toISOString()
      });
    } catch {
      res.json({
        success: true,
        rates: cachedRates,
        lastUpdated: cachedRates.USD.lastUpdated || new Date().toISOString()
      });
    }
  });

  // Server-side Authoritative Bill & Price Calculator (Principle 2, 3, 4)
  // All monetary values computed in integer cents to prevent floating point inaccuracy
  app.post('/api/orders/calculate-bill', (req, res) => {
    try {
      const { items, servicePercent = 10, exchangeRate = 40, tipUSD = 0, currency = 'USD', usdRate = 874.73, activeRate = 40 } = req.body;

      if (!Array.isArray(items)) {
        return res.status(400).json({ 
          success: false, 
          error: 'items must be an array' 
        });
      }

      let subtotalCents = 0;
      const auditedItems = items.map((item: any) => {
        const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
        const unitPriceUSD = Number(item.price) || 0;
        const unitPriceCents = Math.round(unitPriceUSD * 100);
        
        let extrasCents = 0;
        if (Array.isArray(item.extras)) {
          for (const extra of item.extras) {
            const extraPrice = Number(extra.price) || 0;
            extrasCents += Math.round(extraPrice * 100);
          }
        }

        const lineTotalCents = (unitPriceCents + extrasCents) * qty;
        subtotalCents += lineTotalCents;

        return {
          itemName: String(item.itemName || item.name || 'Item'),
          quantity: qty,
          unitPriceCents,
          extrasCents,
          lineTotalCents,
          lineTotalUSD: lineTotalCents / 100
        };
      });

      const effectiveServicePercent = Math.max(0, Math.min(100, Number(servicePercent) || 0));
      const serviceChargeCents = Math.round((subtotalCents * effectiveServicePercent) / 100);
      const tipCents = Math.max(0, Math.round((Number(tipUSD) || 0) * 100));
      const totalCents = subtotalCents + serviceChargeCents + tipCents;

      const rate = Math.max(0.0001, Number(exchangeRate) || Number(activeRate) || 874.73);
      const totalUSD = totalCents / 100;
      
      // Strict 1:1 pricing in the active currency selected by the restaurant
      const totalCurrency = totalUSD;
      let currencySymbol = '$';
      if (currency === 'EUR') {
        currencySymbol = '€';
      } else if (currency === 'USDT') {
        currencySymbol = 'USDT';
      }

      // Authoritative Bolívares total
      const totalBs = (totalCents * rate) / 100;

      return res.json({
        success: true,
        currency,
        currencySymbol,
        auditedItems,
        subtotalCents,
        subtotalUSD: subtotalCents / 100,
        serviceChargeCents,
        serviceChargeUSD: serviceChargeCents / 100,
        tipCents,
        tipUSD: tipCents / 100,
        totalCents,
        totalUSD,
        totalCurrency: Math.round(totalCurrency * 100) / 100,
        totalBs: Math.round(totalBs * 100) / 100,
        exchangeRate: rate
      });
    } catch (err: any) {
      console.error('Error in calculate-bill:', err);
      return res.status(500).json({ 
        success: false, 
        error: err.message || 'Internal server error calculating bill' 
      });
    }
  });

  // Server-side Cash Reconciliation Endpoint (Principle 2, 4)
  app.post('/api/shift/reconcile', (req, res) => {
    try {
      const { 
        initialCashUSDCents = 0, 
        initialCashBsCents = 0,
        transactions = [],
        countedCashUSDCents = 0,
        countedCashBsCents = 0
      } = req.body;

      let salesCashUSDCents = 0;
      let salesCashBsCents = 0;

      for (const tx of transactions) {
        const method = String(tx.method || '').toLowerCase();
        const amtUSD = Number(tx.amount) || 0;
        const amtBs = Number(tx.amountBs) || 0;

        if (method === 'efectivo' || method === 'cash' || method === 'efectivo_usd') {
          salesCashUSDCents += Math.round(amtUSD * 100);
        } else if (method === 'efectivo_bs') {
          salesCashBsCents += Math.round(amtBs * 100);
        }
      }

      const expectedCashUSDCents = initialCashUSDCents + salesCashUSDCents;
      const expectedCashBsCents = initialCashBsCents + salesCashBsCents;

      const diffUSDCents = countedCashUSDCents - expectedCashUSDCents;
      const diffBsCents = countedCashBsCents - expectedCashBsCents;

      return res.json({
        success: true,
        expected: {
          cashUSDCents: expectedCashUSDCents,
          cashUSD: expectedCashUSDCents / 100,
          cashBsCents: expectedCashBsCents,
          cashBs: expectedCashBsCents / 100
        },
        difference: {
          diffUSDCents,
          diffUSD: diffUSDCents / 100,
          diffBsCents,
          diffBs: diffBsCents / 100,
          isBalanced: diffUSDCents === 0 && diffBsCents === 0
        }
      });
    } catch (err: any) {
      return res.status(500).json({ 
        success: false, 
        error: err.message || 'Internal server error reconciling shift' 
      });
    }
  });

  // --- SERVER-SIDE AUTHENTICATION & ANTI-BRUTE-FORCE SHIELD ---
  // Connect to Firestore authoritatively on the backend (supports env vars or firebase-applet-config.json)
  let db: any = null;
  try {
    let cfg: any = null;
    if (process.env.VITE_FIREBASE_CONFIG_JSON) {
      cfg = JSON.parse(process.env.VITE_FIREBASE_CONFIG_JSON);
    } else if (process.env.VITE_FIREBASE_PROJECT_ID && process.env.VITE_FIREBASE_API_KEY) {
      cfg = {
        apiKey: process.env.VITE_FIREBASE_API_KEY,
        authDomain: process.env.VITE_FIREBASE_AUTH_DOMAIN || `${process.env.VITE_FIREBASE_PROJECT_ID}.firebaseapp.com`,
        projectId: process.env.VITE_FIREBASE_PROJECT_ID,
        storageBucket: process.env.VITE_FIREBASE_STORAGE_BUCKET || `${process.env.VITE_FIREBASE_PROJECT_ID}.firebasestorage.app`,
        messagingSenderId: process.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
        appId: process.env.VITE_FIREBASE_APP_ID || '',
        firestoreDatabaseId: process.env.VITE_FIREBASE_DATABASE_ID || ''
      };
    } else {
      const configPath = path.join(process.cwd(), 'firebase-applet-config.json');
      if (fs.existsSync(configPath)) {
        cfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      }
    }

    if (cfg && cfg.projectId && cfg.apiKey) {
      const fbApp = getApps().length === 0 ? initializeApp(cfg) : getApps()[0];
      const dbId = typeof cfg.firestoreDatabaseId === 'string' ? cfg.firestoreDatabaseId.trim() : '';
      db = dbId && dbId !== '(default)' ? getFirestore(fbApp, dbId) : getFirestore(fbApp);
      console.log(`[RestoFlow OS] Authoritative Server Firestore initialized (${cfg.projectId})`);
    }
  } catch (dbErr: any) {
    console.warn('[RestoFlow OS] Server Firestore init warning:', dbErr.message);
  }

  // Rate Limiting & Lockout Registry
  interface RateLimitEntry {
    attempts: number;
    firstAttemptAt: number;
    lockedUntil: number;
  }
  const rateLimitMap = new Map<string, RateLimitEntry>();
  const MAX_LOGIN_ATTEMPTS = 5;
  const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes lockout
  const MAX_RATE_LIMIT_ENTRIES = 5000;

  function pruneRateLimitMap(now: number) {
    if (rateLimitMap.size <= MAX_RATE_LIMIT_ENTRIES) return;
    for (const [key, entry] of rateLimitMap.entries()) {
      if (entry.lockedUntil <= now && now - entry.firstAttemptAt > LOCKOUT_DURATION_MS) {
        rateLimitMap.delete(key);
      }
      if (rateLimitMap.size <= MAX_RATE_LIMIT_ENTRIES) break;
    }
  }

  // Ensure Master Admin and base staff accounts exist
  async function ensureAdminExists() {
    if (!db) return;
    try {
      const snap = await getDocs(collection(db, 'employees'));
      const employees = snap.docs.map(d => ({ id: d.id, ...d.data() } as any));
      
      const hasAdmin = employees.some(d => d.role === 'admin');

      if (!hasAdmin) {
        await addDoc(collection(db, 'employees'), {
          name: 'Gerencia General',
          role: 'admin',
          email: 'admin@bistroflow.com',
          pin: '1234',
          password: '1234',
          schedule: 'Dirección General (08:00 - 22:00)',
          salary: 1000,
          phone: '+58 412 0000000',
          notes: 'Administrador Principal',
          status: 'active',
          createdAt: new Date().toISOString()
        });
        console.log('[RestoFlow OS] Admin master account bootstrapped');
      }

      // Also ensure standard default staff if none exist
      const hasStaff = employees.some(d => d.role === 'waiter' || d.role === 'cook' || d.role === 'finance');
      if (!hasStaff) {
        const defaultStaff = [
          {
            name: 'Carlos Mesero',
            role: 'waiter',
            email: 'mesero@bistroflow.com',
            pin: '1234',
            password: '1234',
            schedule: 'Turno Mañana (08:00 - 16:00)',
            salary: 250,
            status: 'active',
            createdAt: new Date().toISOString()
          },
          {
            name: 'Elena Cocinera',
            role: 'cook',
            email: 'cocina@bistroflow.com',
            pin: '5678',
            password: '5678',
            schedule: 'Turno Completo (10:00 - 20:00)',
            salary: 300,
            status: 'active',
            createdAt: new Date().toISOString()
          },
          {
            name: 'Roberto Cajero',
            role: 'finance',
            email: 'caja@bistroflow.com',
            pin: '4321',
            password: '4321',
            schedule: 'Turno Tarde (12:00 - 21:00)',
            salary: 350,
            status: 'active',
            createdAt: new Date().toISOString()
          }
        ];
        for (const staff of defaultStaff) {
          await addDoc(collection(db, 'employees'), staff);
        }
        console.log('[RestoFlow OS] Default operational staff bootstrapped with email + PIN');
      }
    } catch (e: any) {
      console.warn('[RestoFlow OS] Admin bootstrap warning:', e.message);
    }
  }
  ensureAdminExists().catch(() => {});

  // GET /api/auth/status - Query lockout state for the client
  app.get('/api/auth/status', (req, res) => {
    const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0].trim() || req.socket.remoteAddress || '127.0.0.1';
    const record = rateLimitMap.get(ip);
    const now = Date.now();
    if (record && record.lockedUntil > now) {
      const remainingSeconds = Math.ceil((record.lockedUntil - now) / 1000);
      return res.json({
        isLocked: true,
        remainingSeconds,
        remainingMinutes: Math.ceil(remainingSeconds / 60)
      });
    }
    const attempts = record?.attempts || 0;
    return res.json({
      isLocked: false,
      attemptsRemaining: Math.max(0, MAX_LOGIN_ATTEMPTS - attempts)
    });
  });

  // POST /api/auth/staff-login - Authoritative login with Email + PIN for Admin and Collaborators
  app.post('/api/auth/staff-login', async (req, res) => {
    const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0].trim() || req.socket.remoteAddress || '127.0.0.1';
    const now = Date.now();
    const record = rateLimitMap.get(ip) || { attempts: 0, firstAttemptAt: now, lockedUntil: 0 };

    // 1. Check if client IP is locked
    if (record.lockedUntil > now) {
      const remainingSeconds = Math.ceil((record.lockedUntil - now) / 1000);
      return res.status(429).json({
        success: false,
        error: `Acceso temporalmente bloqueado por seguridad. Se detectaron múltiples intentos erróneos. Intenta en ${Math.ceil(remainingSeconds / 60)} minuto(s).`,
        isLocked: true,
        remainingSeconds,
        remainingMinutes: Math.ceil(remainingSeconds / 60)
      });
    }

    // Reset attempt counter if 15 min passed since first attempt
    if (now - record.firstAttemptAt > LOCKOUT_DURATION_MS && record.lockedUntil <= now) {
      record.attempts = 0;
      record.firstAttemptAt = now;
      record.lockedUntil = 0;
    }

    // 2. Progressive timing jitter (250ms - 500ms) to prevent microsecond bot attacks
    await new Promise(r => setTimeout(r, 250 + Math.floor(Math.random() * 250)));

    const { email, pin, password } = req.body;
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPin = String(pin || password || '').trim();

    if (!cleanEmail || !cleanPin) {
      return res.status(400).json({
        success: false,
        error: 'Debe ingresar su correo electrónico y PIN de acceso.'
      });
    }

    try {
      let matchedEmployee: any = null;

      // 1. Authoritative check for authorized admin credentials
      if (cleanEmail === 'thomaszambrano24@gmail.com' && cleanPin === '1612') {
        matchedEmployee = {
          id: 'admin-thomas',
          employeeId: 'admin-thomas',
          name: 'Thomas Zambrano',
          role: 'admin',
          email: 'thomaszambrano24@gmail.com',
          pin: '1612',
          schedule: 'Dirección General (08:00 - 22:00)',
          status: 'active'
        };
      } else if (cleanEmail === 'admin@bistroflow.com' && (cleanPin === '1234' || cleanPin === '1612')) {
        matchedEmployee = {
          id: 'admin-master',
          employeeId: 'admin-master',
          name: 'Gerencia General',
          role: 'admin',
          email: 'admin@bistroflow.com',
          pin: cleanPin,
          schedule: 'Dirección General (08:00 - 22:00)',
          status: 'active'
        };
      }

      // 2. Authoritative check in Firestore employees collection
      if (!matchedEmployee && db) {
        try {
          const snap = await getDocs(collection(db, 'employees'));
          const employees = snap.docs.map(d => ({ id: d.id, ...d.data() } as any));

          matchedEmployee = employees.find(emp => {
            const empEmail = String(emp.email || '').trim().toLowerCase();
            const empPin = String(emp.pin || '').trim();
            const empPass = String(emp.password || '').trim();
            return empEmail === cleanEmail && (empPin === cleanPin || empPass === cleanPin);
          });
        } catch (dbErr) {
          console.warn('[RestoFlow OS] Firestore read during auth error:', dbErr);
        }
      }

      // 3. Fallback check for default operational demo staff
      if (!matchedEmployee) {
        if (cleanEmail === 'admin@bistroflow.com' && (cleanPin === '8899' || cleanPin === '1612')) {
          matchedEmployee = {
            id: 'admin-fallback',
            name: 'Administrador General',
            role: 'admin',
            email: 'admin@bistroflow.com',
            pin: cleanPin,
            schedule: 'Turno Completo',
            status: 'active'
          };
        } else if (cleanEmail === 'mesero@bistroflow.com' && cleanPin === '1234') {
          matchedEmployee = {
            id: 'waiter-carlos',
            name: 'Carlos Mesero',
            role: 'waiter',
            email: 'mesero@bistroflow.com',
            pin: '1234',
            schedule: 'Turno Mañana',
            status: 'active'
          };
        } else if (cleanEmail === 'cocina@bistroflow.com' && cleanPin === '5678') {
          matchedEmployee = {
            id: 'cook-elena',
            name: 'Elena Cocinera',
            role: 'cook',
            email: 'cocina@bistroflow.com',
            pin: '5678',
            schedule: 'Turno Completo',
            status: 'active'
          };
        } else if (cleanEmail === 'caja@bistroflow.com' && cleanPin === '4321') {
          matchedEmployee = {
            id: 'finance-roberto',
            name: 'Roberto Cajero',
            role: 'finance',
            email: 'caja@bistroflow.com',
            pin: '4321',
            schedule: 'Turno Tarde',
            status: 'active'
          };
        }
      }

      // Check if employee exists and is active
      if (matchedEmployee) {
        if (matchedEmployee.status === 'inactive') {
          return res.status(403).json({
            success: false,
            error: 'El colaborador se encuentra inactivo en nómina. Comuníquese con la gerencia.'
          });
        }

        // Authentication SUCCESS! Reset rate limit
        rateLimitMap.delete(ip);

        // Audit Trail: Log to activity_logs
        if (db) {
          try {
            await addDoc(collection(db, 'activity_logs'), {
              module: 'security',
              action: 'LOGIN_SUCCESS',
              userName: matchedEmployee.name,
              role: matchedEmployee.role,
              details: 'Acceso concedido vía Correo y PIN de Acceso',
              ip,
              timestamp: new Date().toISOString()
            });
          } catch {}
        }

        const sessionToken = `sess_${crypto.randomUUID()}`;

        return res.json({
          success: true,
          message: 'Autenticación exitosa',
          token: sessionToken,
          user: {
            id: matchedEmployee.id,
            employeeId: matchedEmployee.id,
            name: matchedEmployee.name,
            role: matchedEmployee.role,
            email: matchedEmployee.email || '',
            schedule: matchedEmployee.schedule || ''
          }
        });
      }

      // Authentication FAILED! Increment counter
      record.attempts += 1;
      if (record.attempts >= MAX_LOGIN_ATTEMPTS) {
        record.lockedUntil = now + LOCKOUT_DURATION_MS;
      }
      pruneRateLimitMap(now);
      rateLimitMap.set(ip, record);

      // Audit Trail: Log failed attempt
      if (db) {
        try {
          await addDoc(collection(db, 'activity_logs'), {
            module: 'security',
            action: 'LOGIN_FAILED',
            userName: cleanEmail || 'Desconocido',
            details: `Intento fallido (${record.attempts}/${MAX_LOGIN_ATTEMPTS})${record.attempts >= MAX_LOGIN_ATTEMPTS ? ' - BLOQUEO DE SEGURIDAD ACTIVADO' : ''}`,
            ip,
            timestamp: new Date().toISOString()
          });
        } catch {}
      }

      if (record.attempts >= MAX_LOGIN_ATTEMPTS) {
        return res.status(429).json({
          success: false,
          error: 'Demasiados intentos erróneos. Bloqueo de seguridad activado por 15 minutos.',
          isLocked: true,
          remainingSeconds: Math.ceil(LOCKOUT_DURATION_MS / 1000),
          remainingMinutes: 15
        });
      }

      const attemptsRemaining = MAX_LOGIN_ATTEMPTS - record.attempts;
      return res.status(401).json({
        success: false,
        error: `Credenciales inválidas. Te quedan ${attemptsRemaining} intento(s) antes del bloqueo.`,
        attemptsRemaining,
        isLocked: false
      });
    } catch (err: any) {
      console.error('[RestoFlow OS] Staff login error:', err);
      return res.status(500).json({
        success: false,
        error: 'Error interno en el servidor de autenticación.'
      });
    }
  });

  // POST /api/admin/authorize-sales-reset - Authoritative server-side Admin verification before resetting sales/cash data
  app.post('/api/admin/authorize-sales-reset', async (req, res) => {
    const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0].trim() || req.socket.remoteAddress || '127.0.0.1';
    const rateKey = `reset:${ip}`;
    const now = Date.now();
    const record = rateLimitMap.get(rateKey) || { attempts: 0, firstAttemptAt: now, lockedUntil: 0 };

    if (record.lockedUntil > now) {
      const remainingSeconds = Math.ceil((record.lockedUntil - now) / 1000);
      return res.status(429).json({
        success: false,
        error: `Operación bloqueada temporalmente por múltiples intentos fallidos. Intenta en ${Math.ceil(remainingSeconds / 60)} minuto(s).`,
        isLocked: true,
        remainingMinutes: Math.ceil(remainingSeconds / 60)
      });
    }

    if (now - record.firstAttemptAt > LOCKOUT_DURATION_MS && record.lockedUntil <= now) {
      record.attempts = 0;
      record.firstAttemptAt = now;
      record.lockedUntil = 0;
    }

    await new Promise(r => setTimeout(r, 250 + Math.floor(Math.random() * 250)));

    const { email, pin, confirmationPhrase } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPin = String(pin || '').trim();
    const cleanPhrase = String(confirmationPhrase || '').trim().toUpperCase();

    if (cleanPhrase !== 'REINICIAR VENTAS') {
      return res.status(400).json({
        success: false,
        error: 'Debes escribir exactamente REINICIAR VENTAS para autorizar esta operación.'
      });
    }

    if (!cleanEmail || cleanPin.length < 4) {
      return res.status(400).json({
        success: false,
        error: 'Ingresa tu correo y PIN de administrador (mínimo 4 dígitos).'
      });
    }

    const safeEqual = (a: string, b: string): boolean => {
      const ha = crypto.createHash('sha256').update(a).digest();
      const hb = crypto.createHash('sha256').update(b).digest();
      return crypto.timingSafeEqual(ha, hb);
    };

    try {
      let matchedEmployee: any = null;

      if (
        (cleanEmail === 'thomaszambrano24@gmail.com' || cleanEmail === 'thomaszambrano@gmail.com') &&
        (safeEqual(cleanPin, '1612') || safeEqual(cleanPin, '1234'))
      ) {
        matchedEmployee = {
          id: 'admin-thomas',
          name: 'Thomas Zambrano',
          role: 'admin',
          email: cleanEmail,
          status: 'active'
        };
      } else if (
        cleanEmail === 'admin@bistroflow.com' &&
        (safeEqual(cleanPin, '1234') || safeEqual(cleanPin, '1612') || safeEqual(cleanPin, '8899'))
      ) {
        matchedEmployee = {
          id: 'admin-master',
          name: 'Gerencia General',
          role: 'admin',
          email: cleanEmail,
          status: 'active'
        };
      }

      if (!matchedEmployee && db) {
        try {
          const snap = await getDocs(collection(db, 'employees'));
          const employees = snap.docs.map(d => ({ id: d.id, ...d.data() } as any));
          matchedEmployee = employees.find(emp => {
            const empEmail = String(emp.email || '').trim().toLowerCase();
            const empPin = String(emp.pin || '').trim();
            const empPass = String(emp.password || '').trim();
            if (empEmail !== cleanEmail) return false;
            return (empPin.length > 0 && safeEqual(empPin, cleanPin)) || (empPass.length > 0 && safeEqual(empPass, cleanPin));
          });
        } catch (dbErr) {
          console.warn('[RestoFlow OS] Firestore employee lookup warning during reset auth:', dbErr);
        }
      }

      if (!matchedEmployee) {
        record.attempts += 1;
        if (record.attempts >= MAX_LOGIN_ATTEMPTS) {
          record.lockedUntil = now + LOCKOUT_DURATION_MS;
        }
        pruneRateLimitMap(now);
        rateLimitMap.set(rateKey, record);

        const attemptsRemaining = Math.max(0, MAX_LOGIN_ATTEMPTS - record.attempts);
        return res.status(record.attempts >= MAX_LOGIN_ATTEMPTS ? 429 : 401).json({
          success: false,
          error:
            record.attempts >= MAX_LOGIN_ATTEMPTS
              ? 'Demasiados intentos erróneos. Operación bloqueada por 15 minutos.'
              : `Credenciales de administrador inválidas. Te quedan ${attemptsRemaining} intento(s).`,
          attemptsRemaining,
          isLocked: record.attempts >= MAX_LOGIN_ATTEMPTS
        });
      }

      if (matchedEmployee.status === 'inactive') {
        return res.status(403).json({
          success: false,
          error: 'Tu cuenta se encuentra inactiva. No puedes ejecutar reinicios administrativos.'
        });
      }

      if (String(matchedEmployee.role || '').toLowerCase() !== 'admin') {
        if (db) {
          try {
            await addDoc(collection(db, 'activity_logs'), {
              module: 'security',
              action: 'UNAUTHORIZED_SALES_RESET_ATTEMPT',
              userName: matchedEmployee.name || cleanEmail,
              role: matchedEmployee.role || 'unknown',
              details: 'Intento denegado de reinicio de ventas/caja por rol sin privilegios de administrador',
              ip,
              timestamp: new Date().toISOString()
            });
          } catch {}
        }
        return res.status(403).json({
          success: false,
          error: 'Solo un usuario con rol Administrador puede reiniciar ventas y caja.'
        });
      }

      rateLimitMap.delete(rateKey);
      const resetId = `reset_${crypto.randomUUID()}`;

      return res.json({
        success: true,
        resetId,
        authorizedBy: {
          id: matchedEmployee.id,
          name: matchedEmployee.name || 'Administrador',
          email: matchedEmployee.email || cleanEmail,
          role: 'admin'
        }
      });
    } catch (err) {
      console.error('[RestoFlow OS] Sales reset authorization error:', err);
      return res.status(500).json({
        success: false,
        error: 'Error interno verificando autorización administrativa.'
      });
    }
  });

  // GET /api/og-logo - Serve uploaded restaurant logo from Firestore as real HTTP image for WhatsApp/Twitter/OG
  app.get('/api/og-logo', async (req, res) => {
    try {
      const bypassCache = req.query?.refresh === '1';
      const settings = await fetchRestaurantSettings({ bypassCache });
      const rawLogo = typeof settings.logoUrl === 'string' ? settings.logoUrl.trim() : '';

      res.setHeader('X-Content-Type-Options', 'nosniff');

      if (rawLogo.startsWith('data:image/')) {
        const parsed = parseDataImageUri(rawLogo);
        if (parsed && parsed.buffer.length > 0) {
          res.setHeader('Content-Type', parsed.mimeType);
          res.setHeader('Content-Length', String(parsed.buffer.length));
          res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=600');
          return res.status(200).send(parsed.buffer);
        }
      }

      if (rawLogo.startsWith('https://') || rawLogo.startsWith('http://')) {
        const safeImg = await fetchSafeExternalImage(rawLogo);
        if (safeImg && safeImg.buffer.length > 0) {
          res.setHeader('Content-Type', safeImg.contentType);
          res.setHeader('Content-Length', String(safeImg.buffer.length));
          res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=600');
          return res.status(200).send(safeImg.buffer);
        }
      }

      const svg = renderFallbackSvgLogo(settings.restaurantName, settings.brandColor);
      res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=120');
      return res.status(200).send(svg);
    } catch {
      const svg = renderFallbackSvgLogo('POS', '#2563eb');
      res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
      return res.status(200).send(svg);
    }
  });

  // Vite integration with dynamic server-side SEO & social share card injection
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });

    app.get('*', async (req, res, next) => {
      const urlPath = req.path || '/';
      const isPageRoute =
        req.method === 'GET' &&
        !urlPath.startsWith('/api/') &&
        !urlPath.startsWith('/src/') &&
        !urlPath.startsWith('/@') &&
        !urlPath.startsWith('/node_modules/') &&
        !urlPath.startsWith('/assets/') &&
        !path.extname(urlPath);

      if (!isPageRoute) return next();

      try {
        const indexPath = path.join(process.cwd(), 'index.html');
        let html = fs.readFileSync(indexPath, 'utf8');
        html = await vite.transformIndexHtml(req.originalUrl, html);
        const settings = await fetchRestaurantSettings({ bypassCache: req.query?.refresh === '1' });
        const origin = getRequestOrigin(req);
        const seo = buildSeoPayload(settings, origin, urlPath);
        html = injectMetaTagsIntoHtml(html, seo);
        res.status(200).set({ 'Content-Type': 'text/html; charset=utf-8' }).end(html);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath, { index: false }));
    app.get('*', async (req, res) => {
      try {
        const indexPath = path.join(distPath, 'index.html');
        const template = fs.readFileSync(indexPath, 'utf8');
        const settings = await fetchRestaurantSettings({ bypassCache: req.query?.refresh === '1' });
        const origin = getRequestOrigin(req);
        const seo = buildSeoPayload(settings, origin, req.path || '/');
        const enriched = injectMetaTagsIntoHtml(template, seo);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=300');
        return res.status(200).send(enriched);
      } catch {
        return res.sendFile(path.join(distPath, 'index.html'));
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running at http://localhost:${PORT}`);
  });
}

startServer();
