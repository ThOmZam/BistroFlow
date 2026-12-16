import { initializeApp, deleteApp, type FirebaseApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore, initializeFirestore, doc, getDocFromServer, type Firestore } from 'firebase/firestore';
import defaultAppletConfig from '../../firebase-applet-config.json';

export interface FirebaseRuntimeConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  firestoreDatabaseId?: string;
  measurementId?: string;
}

export type FirebaseConfigSource = 'local_override' | 'vercel_env' | 'default_file';

export const FIREBASE_CONFIG_STORAGE_KEY = 'pos_custom_firebase_config';

function cleanStr(val: unknown): string {
  return typeof val === 'string' ? val.trim() : '';
}

export function normalizeFirebaseConfig(raw: Partial<FirebaseRuntimeConfig>): FirebaseRuntimeConfig {
  const projectId = cleanStr(raw.projectId);
  const dbId = cleanStr(raw.firestoreDatabaseId);
  return {
    apiKey: cleanStr(raw.apiKey),
    authDomain: cleanStr(raw.authDomain) || (projectId ? `${projectId}.firebaseapp.com` : ''),
    projectId,
    storageBucket: cleanStr(raw.storageBucket) || (projectId ? `${projectId}.firebasestorage.app` : ''),
    messagingSenderId: cleanStr(raw.messagingSenderId),
    appId: cleanStr(raw.appId),
    firestoreDatabaseId: dbId && dbId !== '(default)' ? dbId : '',
    measurementId: cleanStr(raw.measurementId),
  };
}

export function isValidFirebaseConfig(cfg: Partial<FirebaseRuntimeConfig> | null | undefined): cfg is FirebaseRuntimeConfig {
  if (!cfg) return false;
  return Boolean(cleanStr(cfg.apiKey) && cleanStr(cfg.projectId) && cleanStr(cfg.appId));
}

export function getDefaultFirebaseConfig(): FirebaseRuntimeConfig {
  return normalizeFirebaseConfig(defaultAppletConfig as Partial<FirebaseRuntimeConfig>);
}

export function getEnvFirebaseConfig(): FirebaseRuntimeConfig | null {
  try {
    const env = (import.meta as any).env || {};
    if (env.VITE_FIREBASE_CONFIG_JSON) {
      const parsed = JSON.parse(String(env.VITE_FIREBASE_CONFIG_JSON));
      const normalized = normalizeFirebaseConfig(parsed);
      if (isValidFirebaseConfig(normalized)) return normalized;
    }
    if (env.VITE_FIREBASE_PROJECT_ID && env.VITE_FIREBASE_API_KEY && env.VITE_FIREBASE_APP_ID) {
      const normalized = normalizeFirebaseConfig({
        apiKey: env.VITE_FIREBASE_API_KEY,
        authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
        projectId: env.VITE_FIREBASE_PROJECT_ID,
        storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
        messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
        appId: env.VITE_FIREBASE_APP_ID,
        firestoreDatabaseId: env.VITE_FIREBASE_DATABASE_ID,
        measurementId: env.VITE_FIREBASE_MEASUREMENT_ID,
      });
      if (isValidFirebaseConfig(normalized)) return normalized;
    }
  } catch (err) {
    console.warn('[Firebase] Error leyendo variables de entorno VITE_FIREBASE_*:', err);
  }
  return null;
}

export function getSavedCustomFirebaseConfig(): FirebaseRuntimeConfig | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(FIREBASE_CONFIG_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const normalized = normalizeFirebaseConfig(parsed);
    return isValidFirebaseConfig(normalized) ? normalized : null;
  } catch {
    return null;
  }
}

export function saveCustomFirebaseConfig(cfg: Partial<FirebaseRuntimeConfig>): FirebaseRuntimeConfig {
  const normalized = normalizeFirebaseConfig(cfg);
  if (!isValidFirebaseConfig(normalized)) {
    throw new Error('Faltan campos obligatorios: Project ID, API Key y App ID.');
  }
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(FIREBASE_CONFIG_STORAGE_KEY, JSON.stringify(normalized));
  }
  return normalized;
}

export function clearCustomFirebaseConfig(): void {
  if (typeof window !== 'undefined') {
    window.localStorage.removeItem(FIREBASE_CONFIG_STORAGE_KEY);
  }
}

/**
 * Parses either a JSON object or the JS `const firebaseConfig = { ... };` snippet
 * copied directly from the Firebase Console.
 */
export function parseFirebaseConfigSnippet(rawInput: string): Partial<FirebaseRuntimeConfig> | null {
  const text = rawInput.trim();
  if (!text) return null;

  // 1. Try direct JSON first
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === 'object') {
      return normalizeFirebaseConfig(parsed);
    }
  } catch {
    // Fall through to flexible key-value extraction
  }

  // 2. Extract standard Firebase config keys from JS snippet or .env lines
  const extractKey = (keys: string[]): string => {
    for (const key of keys) {
      // Matches JS/JSON key: "value" or 'value' or .env KEY="value" / KEY=value
      const jsRegex = new RegExp(`["']?${key}["']?\\s*[:=]\\s*["'\`]([^"'\`\\n]+)["'\`]`, 'i');
      const m = text.match(jsRegex);
      if (m?.[1]) return m[1].trim();
      const envRegex = new RegExp(`^\\s*${key}\\s*=\\s*([^#\\s"'\`]+)`, 'im');
      const mEnv = text.match(envRegex);
      if (mEnv?.[1]) return mEnv[1].trim();
    }
    return '';
  };

  const extracted: Partial<FirebaseRuntimeConfig> = {
    apiKey: extractKey(['apiKey', 'VITE_FIREBASE_API_KEY']),
    authDomain: extractKey(['authDomain', 'VITE_FIREBASE_AUTH_DOMAIN']),
    projectId: extractKey(['projectId', 'VITE_FIREBASE_PROJECT_ID']),
    storageBucket: extractKey(['storageBucket', 'VITE_FIREBASE_STORAGE_BUCKET']),
    messagingSenderId: extractKey(['messagingSenderId', 'VITE_FIREBASE_MESSAGING_SENDER_ID']),
    appId: extractKey(['appId', 'VITE_FIREBASE_APP_ID']),
    firestoreDatabaseId: extractKey(['firestoreDatabaseId', 'databaseId', 'VITE_FIREBASE_DATABASE_ID']),
    measurementId: extractKey(['measurementId', 'VITE_FIREBASE_MEASUREMENT_ID']),
  };

  const hasAny = Object.values(extracted).some(Boolean);
  return hasAny ? normalizeFirebaseConfig(extracted) : null;
}

export function formatVercelEnvBlock(cfg: Partial<FirebaseRuntimeConfig>): string {
  const n = normalizeFirebaseConfig(cfg);
  const lines = [
    `VITE_FIREBASE_API_KEY="${n.apiKey}"`,
    `VITE_FIREBASE_AUTH_DOMAIN="${n.authDomain}"`,
    `VITE_FIREBASE_PROJECT_ID="${n.projectId}"`,
    `VITE_FIREBASE_STORAGE_BUCKET="${n.storageBucket}"`,
    `VITE_FIREBASE_MESSAGING_SENDER_ID="${n.messagingSenderId}"`,
    `VITE_FIREBASE_APP_ID="${n.appId}"`,
  ];
  if (n.firestoreDatabaseId) {
    lines.push(`VITE_FIREBASE_DATABASE_ID="${n.firestoreDatabaseId}"`);
  }
  if (n.measurementId) {
    lines.push(`VITE_FIREBASE_MEASUREMENT_ID="${n.measurementId}"`);
  }
  return lines.join('\n');
}

function resolveRuntimeFirebaseConfig(): { config: FirebaseRuntimeConfig; source: FirebaseConfigSource } {
  const localCfg = getSavedCustomFirebaseConfig();
  if (localCfg) {
    return { config: localCfg, source: 'local_override' };
  }
  const envCfg = getEnvFirebaseConfig();
  if (envCfg) {
    return { config: envCfg, source: 'vercel_env' };
  }
  return { config: getDefaultFirebaseConfig(), source: 'default_file' };
}

const resolved = resolveRuntimeFirebaseConfig();
export const activeFirebaseConfig: FirebaseRuntimeConfig = resolved.config;
export const activeFirebaseConfigSource: FirebaseConfigSource = resolved.source;

const firebaseInitOptions: Record<string, string> = {
  apiKey: activeFirebaseConfig.apiKey,
  authDomain: activeFirebaseConfig.authDomain,
  projectId: activeFirebaseConfig.projectId,
  storageBucket: activeFirebaseConfig.storageBucket,
  messagingSenderId: activeFirebaseConfig.messagingSenderId,
  appId: activeFirebaseConfig.appId,
};
if (activeFirebaseConfig.measurementId) {
  firebaseInitOptions.measurementId = activeFirebaseConfig.measurementId;
}

function createFirestoreInstance(firebaseApp: FirebaseApp, databaseId?: string): Firestore {
  const settings =
    typeof window !== 'undefined'
      ? { experimentalAutoDetectLongPolling: true, ignoreUndefinedProperties: true }
      : { ignoreUndefinedProperties: true };
  try {
    return databaseId
      ? initializeFirestore(firebaseApp, settings, databaseId)
      : initializeFirestore(firebaseApp, settings);
  } catch {
    // Fallback if this app/database was already initialized (e.g., during HMR reload)
    return databaseId ? getFirestore(firebaseApp, databaseId) : getFirestore(firebaseApp);
  }
}

const app = initializeApp(firebaseInitOptions);
export const db = createFirestoreInstance(app, activeFirebaseConfig.firestoreDatabaseId || undefined);
export const auth = getAuth(app);

if (typeof window !== 'undefined') {
  (async function testConnection() {
    try {
      await getDocFromServer(doc(db, 'test', 'connection'));
    } catch (error) {
      if (error instanceof Error && error.message.includes('the client is offline')) {
        console.error('Please check your Firebase configuration.');
      }
    }
  })();
}

/**
 * Tests connectivity against a candidate Firebase/Firestore configuration using an
 * isolated temporary app instance that is torn down immediately after testing.
 */
export async function testFirebaseConnection(
  candidate: Partial<FirebaseRuntimeConfig>
): Promise<{ ok: boolean; latencyMs: number; message: string; details?: string }> {
  const normalized = normalizeFirebaseConfig(candidate);
  if (!isValidFirebaseConfig(normalized)) {
    return {
      ok: false,
      latencyMs: 0,
      message: 'Faltan campos obligatorios (Project ID, API Key y App ID).',
    };
  }

  const start = performance.now();
  let tempApp: FirebaseApp | null = null;
  try {
    const appName = `__fb_test_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    tempApp = initializeApp(
      {
        apiKey: normalized.apiKey,
        authDomain: normalized.authDomain,
        projectId: normalized.projectId,
        storageBucket: normalized.storageBucket,
        messagingSenderId: normalized.messagingSenderId,
        appId: normalized.appId,
      },
      appName
    );
    const tempDb = createFirestoreInstance(tempApp, normalized.firestoreDatabaseId || undefined);

    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Tiempo de espera agotado (8s). Verifica el Project ID, Database ID o conexión a internet.')), 8000)
    );

    const snap = await Promise.race([
      getDocFromServer(doc(tempDb, 'settings', 'general')),
      timeoutPromise,
    ]);

    const latencyMs = Math.round(performance.now() - start);
    return {
      ok: true,
      latencyMs,
      message: snap.exists()
        ? `Conexión exitosa (${latencyMs} ms). Base de datos con configuración existente detectada.`
        : `Conexión exitosa (${latencyMs} ms). Base de datos limpia lista para iniciar.`,
      details: `Proyecto: ${normalized.projectId} · DB: ${normalized.firestoreDatabaseId || '(default)'}`,
    };
  } catch (err: any) {
    const latencyMs = Math.round(performance.now() - start);
    const code = String(err?.code || '').toLowerCase();
    const msg = String(err?.message || err);

    if (code.includes('permission-denied') || msg.toLowerCase().includes('permission')) {
      return {
        ok: true,
        latencyMs,
        message: `Servidor Firestore alcanzado (${latencyMs} ms), pero las Reglas de Seguridad bloquearon la lectura de prueba.`,
        details: 'Asegúrate de publicar las reglas de Firestore (firestore.rules) en este proyecto antes de operar.',
      };
    }

    if (msg.toLowerCase().includes('offline') || code.includes('unavailable')) {
      return {
        ok: false,
        latencyMs,
        message: 'No se pudo conectar con Firestore. Verifica que el Project ID y el Firestore Database ID existan y estén habilitados.',
        details: msg,
      };
    }

    return {
      ok: false,
      latencyMs,
      message: `Error de conexión: ${msg}`,
    };
  } finally {
    if (tempApp) {
      try {
        await deleteApp(tempApp);
      } catch {
        // Ignore cleanup errors
      }
    }
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}
