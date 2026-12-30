import React, { useState } from 'react';
import {
  Database,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Copy,
  Check,
  RotateCcw,
  Sparkles,
  Server,
  Globe,
  HardDrive,
  Eye,
  EyeOff,
  Save,
  ClipboardPaste,
  ShieldCheck,
  ExternalLink,
  Trash2,
  Lock,
  Package,
  X,
  Loader2,
  ShieldAlert,
} from 'lucide-react';
import {
  activeFirebaseConfig,
  activeFirebaseConfigSource,
  clearCustomFirebaseConfig,
  formatVercelEnvBlock,
  getDefaultFirebaseConfig,
  getEnvFirebaseConfig,
  isValidFirebaseConfig,
  normalizeFirebaseConfig,
  parseFirebaseConfigSnippet,
  saveCustomFirebaseConfig,
  testFirebaseConnection,
  type FirebaseRuntimeConfig,
} from '../lib/firebase';
import {
  authorizeAdminSalesReset,
  executeSalesAndCashReset,
  getSalesResetPreviewCounts,
  type SalesResetOptions,
  type SalesResetPreviewCounts,
  type SalesResetProgress,
  type SalesResetResult,
} from '../lib/salesResetService';
import { playClickSound, playErrorSound, playSuccessSound } from '../lib/audio';

interface TestResult {
  ok: boolean;
  latencyMs: number;
  message: string;
  details?: string;
}

export default function FirebaseDatabaseSettings({
  brandColor = '#2563eb',
  currentUser,
}: {
  brandColor?: string;
  currentUser?: { id?: string; name?: string; email?: string; role?: string } | null;
}) {
  const [form, setForm] = useState<FirebaseRuntimeConfig>({ ...activeFirebaseConfig });
  const [showApiKey, setShowApiKey] = useState(false);
  const [rawSnippet, setRawSnippet] = useState('');
  const [showImporter, setShowImporter] = useState(false);
  const [importFeedback, setImportFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestResult | null>(null);

  const [copiedMode, setCopiedMode] = useState<'env' | 'json' | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [saveMessage, setSaveMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Operational Sales & Cash Reset State (Admin-only, strictly preserves Inventory/Menu/Settings)
  const isAdmin = String(currentUser?.role || '').toLowerCase() === 'admin';
  const [resetOptions, setResetOptions] = useState<SalesResetOptions>({
    resetClientBalances: true,
    resetAccountInitialBalances: true,
    clearFeedback: true,
    clearClientsDirectory: false,
  });
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);
  const [isLoadingCounts, setIsLoadingCounts] = useState(false);
  const [previewCounts, setPreviewCounts] = useState<SalesResetPreviewCounts | null>(null);
  const [resetConfirmPhrase, setResetConfirmPhrase] = useState('');
  const [resetAdminEmail, setResetAdminEmail] = useState(currentUser?.email || '');
  const [resetAdminPin, setResetAdminPin] = useState('');
  const [resetAuthError, setResetAuthError] = useState<string | null>(null);
  const [isRunningSalesReset, setIsRunningSalesReset] = useState(false);
  const [resetProgress, setResetProgress] = useState<SalesResetProgress | null>(null);
  const [resetResult, setResetResult] = useState<SalesResetResult | null>(null);

  const handleOpenSalesResetModal = async () => {
    if (!isAdmin) return;
    playClickSound();
    setResetConfirmPhrase('');
    setResetAdminEmail(currentUser?.email || '');
    setResetAdminPin('');
    setResetAuthError(null);
    setResetProgress(null);
    setResetResult(null);
    setIsResetModalOpen(true);
    setIsLoadingCounts(true);
    try {
      const counts = await getSalesResetPreviewCounts();
      setPreviewCounts(counts);
    } catch {
      setPreviewCounts(null);
    } finally {
      setIsLoadingCounts(false);
    }
  };

  const handleConfirmSalesReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || isRunningSalesReset) return;
    setResetAuthError(null);

    if (resetConfirmPhrase.trim().toUpperCase() !== 'REINICIAR VENTAS') {
      playErrorSound();
      setResetAuthError('Escribe exactamente REINICIAR VENTAS para confirmar.');
      return;
    }
    if (!resetAdminEmail.trim() || resetAdminPin.trim().length < 4) {
      playErrorSound();
      setResetAuthError('Ingresa tu correo y PIN de administrador para autorizar.');
      return;
    }

    setIsRunningSalesReset(true);
    try {
      const authRes = await authorizeAdminSalesReset({
        email: resetAdminEmail,
        pin: resetAdminPin,
        confirmationPhrase: resetConfirmPhrase,
      });

      if (!authRes.ok || !authRes.authorizedBy || !authRes.resetId) {
        playErrorSound();
        setResetAuthError(authRes.error || 'No se pudo verificar la autorización de administrador.');
        setIsRunningSalesReset(false);
        return;
      }

      const result = await executeSalesAndCashReset({
        resetId: authRes.resetId,
        authorizedBy: authRes.authorizedBy,
        options: resetOptions,
        onProgress: (prog) => setResetProgress(prog),
      });

      setResetResult(result);
      setResetAdminPin('');
      if (result.success) {
        playSuccessSound();
      } else {
        playErrorSound();
      }
    } catch (err: any) {
      playErrorSound();
      setResetAuthError(err?.message || 'Ocurrió un error inesperado al reiniciar los datos.');
    } finally {
      setIsRunningSalesReset(false);
    }
  };

  const sourceMeta = {
    local_override: {
      label: 'Configuración Local (Este Navegador)',
      badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
      icon: HardDrive,
      desc: 'Usando credenciales guardadas desde Ajustes en este dispositivo.',
    },
    vercel_env: {
      label: 'Variables de Entorno (Vercel)',
      badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
      icon: Globe,
      desc: 'Conectado automáticamente vía VITE_FIREBASE_* para todos los dispositivos de este despliegue.',
    },
    default_file: {
      label: 'Configuración Predeterminada',
      badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
      icon: Server,
      desc: 'Usando la base de datos por defecto incluida en el proyecto.',
    },
  }[activeFirebaseConfigSource];

  const SourceIcon = sourceMeta.icon;
  const hasUnsavedChanges =
    JSON.stringify(normalizeFirebaseConfig(form)) !== JSON.stringify(normalizeFirebaseConfig(activeFirebaseConfig));

  const handleFieldChange = (field: keyof FirebaseRuntimeConfig, value: string) => {
    setForm((prev) => {
      const next = { ...prev, [field]: value };
      // Auto-fill authDomain and storageBucket if user types projectId and those are empty or match previous projectId
      if (field === 'projectId') {
        const cleanPrev = prev.projectId.trim();
        const cleanNext = value.trim();
        if (!prev.authDomain || prev.authDomain === `${cleanPrev}.firebaseapp.com`) {
          next.authDomain = cleanNext ? `${cleanNext}.firebaseapp.com` : '';
        }
        if (!prev.storageBucket || prev.storageBucket === `${cleanPrev}.firebasestorage.app` || prev.storageBucket === `${cleanPrev}.appspot.com`) {
          next.storageBucket = cleanNext ? `${cleanNext}.firebasestorage.app` : '';
        }
      }
      return next;
    });
    setTestResult(null);
    setSaveMessage(null);
  };

  const handleParseSnippet = () => {
    const parsed = parseFirebaseConfigSnippet(rawSnippet);
    if (!parsed) {
      playErrorSound();
      setImportFeedback({
        type: 'err',
        text: 'No se detectaron campos de Firebase. Pega el objeto firebaseConfig = { ... } o un JSON válido.',
      });
      return;
    }
    setForm((prev) => ({
      ...prev,
      apiKey: parsed.apiKey || prev.apiKey,
      authDomain: parsed.authDomain || prev.authDomain,
      projectId: parsed.projectId || prev.projectId,
      storageBucket: parsed.storageBucket || prev.storageBucket,
      messagingSenderId: parsed.messagingSenderId || prev.messagingSenderId,
      appId: parsed.appId || prev.appId,
      firestoreDatabaseId: parsed.firestoreDatabaseId !== undefined ? parsed.firestoreDatabaseId : prev.firestoreDatabaseId,
      measurementId: parsed.measurementId !== undefined ? parsed.measurementId : prev.measurementId,
    }));
    playSuccessSound();
    setImportFeedback({
      type: 'ok',
      text: `Campos detectados para el proyecto "${parsed.projectId || 'sin Project ID'}". Prueba la conexión antes de guardar.`,
    });
    setTestResult(null);
    setSaveMessage(null);
  };

  const handleTestConnection = async (targetConfig: FirebaseRuntimeConfig = form) => {
    playClickSound();
    setIsTesting(true);
    setTestResult(null);
    try {
      const res = await testFirebaseConnection(targetConfig);
      setTestResult(res);
      if (res.ok) {
        playSuccessSound();
      } else {
        playErrorSound();
      }
    } finally {
      setIsTesting(false);
    }
  };

  const handleSaveAndReconnect = () => {
    const normalized = normalizeFirebaseConfig(form);
    if (!isValidFirebaseConfig(normalized)) {
      playErrorSound();
      setSaveMessage({
        type: 'err',
        text: 'Debes completar al menos Project ID, API Key y App ID para guardar.',
      });
      return;
    }
    try {
      saveCustomFirebaseConfig(normalized);
      playSuccessSound();
      setSaveMessage({
        type: 'ok',
        text: 'Configuración guardada. Reconectando el sistema a la nueva base de datos...',
      });
      setTimeout(() => {
        window.location.reload();
      }, 650);
    } catch (err: any) {
      playErrorSound();
      setSaveMessage({ type: 'err', text: err?.message || 'Error al guardar la configuración.' });
    }
  };

  const handleRestoreDefault = () => {
    clearCustomFirebaseConfig();
    playSuccessSound();
    setConfirmReset(false);
    setSaveMessage({
      type: 'ok',
      text: 'Configuración local eliminada. Restaurando conexión predeterminada...',
    });
    setTimeout(() => {
      window.location.reload();
    }, 650);
  };

  const handleCopyVercelEnv = async () => {
    const text = formatVercelEnvBlock(form);
    try {
      await navigator.clipboard.writeText(text);
      playSuccessSound();
      setCopiedMode('env');
      setTimeout(() => setCopiedMode(null), 2500);
    } catch {
      playErrorSound();
    }
  };

  const handleCopySingleJson = async () => {
    const normalized = normalizeFirebaseConfig(form);
    const jsonLine = `VITE_FIREBASE_CONFIG_JSON='${JSON.stringify(normalized)}'`;
    try {
      await navigator.clipboard.writeText(jsonLine);
      playSuccessSound();
      setCopiedMode('json');
      setTimeout(() => setCopiedMode(null), 2500);
    } catch {
      playErrorSound();
    }
  };

  const envBlockPreview = formatVercelEnvBlock(form);
  const envFallback = getEnvFirebaseConfig();
  const defaultFallback = getDefaultFirebaseConfig();

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Active Connection Overview Card */}
      <div className="bg-white rounded-[32px] p-6 sm:p-8 shadow-sm border border-slate-100">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-100">
          <div className="flex items-start gap-3.5">
            <div
              className="w-12 h-12 rounded-2xl flex items-center justify-center text-white shrink-0 shadow-sm"
              style={{ backgroundColor: brandColor }}
            >
              <Database size={22} />
            </div>
            <div>
              <h3 className="text-lg font-extrabold text-slate-900 tracking-tight">
                Conexión de Base de Datos Firebase
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                Conecta este sistema a cualquier proyecto de Firebase / Firestore y genera variables listas para desplegar el mismo repositorio en múltiples sitios de Vercel.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleTestConnection(activeFirebaseConfig)}
            disabled={isTesting}
            className="px-4 py-2.5 bg-slate-900 hover:bg-black text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-all shrink-0 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw size={14} className={isTesting ? 'animate-spin' : ''} />
            <span>{isTesting ? 'Probando...' : 'Probar Conexión Activa'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-5">
          <div className="bg-slate-50 rounded-2xl p-4 border border-slate-100">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
              Origen Activo
            </span>
            <div className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-extrabold ${sourceMeta.badgeClass}`}>
              <SourceIcon size={12} />
              <span>{sourceMeta.label}</span>
            </div>
            <p className="text-[11px] text-slate-500 mt-2 leading-snug">{sourceMeta.desc}</p>
          </div>

          <div className="bg-slate-50 rounded-2xl p-4 border border-slate-100">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
              Firebase Project ID
            </span>
            <p className="text-sm font-black text-slate-900 font-mono break-all">
              {activeFirebaseConfig.projectId || 'Sin configurar'}
            </p>
            <span className="text-[11px] text-slate-500 block mt-1 truncate">
              {activeFirebaseConfig.authDomain}
            </span>
          </div>

          <div className="bg-slate-50 rounded-2xl p-4 border border-slate-100">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
              Firestore Database ID
            </span>
            <p className="text-sm font-black text-slate-900 font-mono break-all">
              {activeFirebaseConfig.firestoreDatabaseId || '(default)'}
            </p>
            <span className="text-[11px] text-slate-500 block mt-1">
              {activeFirebaseConfig.firestoreDatabaseId ? 'Base de datos nombrada' : 'Base de datos estándar'}
            </span>
          </div>
        </div>
      </div>

      {/* Credentials Form Card */}
      <div className="bg-white rounded-[32px] p-6 sm:p-8 shadow-sm border border-slate-100 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h4 className="text-base font-extrabold text-slate-900">Credenciales del Proyecto Firebase</h4>
            <p className="text-xs text-slate-500 mt-0.5">
              Encuentra estos datos en <span className="font-semibold text-slate-700">Firebase Console → Configuración del proyecto → Tus apps (Web)</span>.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setShowImporter((v) => !v);
              setImportFeedback(null);
              playClickSound();
            }}
            className="px-3.5 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors self-start sm:self-auto cursor-pointer"
          >
            <ClipboardPaste size={14} />
            <span>{showImporter ? 'Ocultar Pegado Rápido' : 'Pegar firebaseConfig / JSON'}</span>
          </button>
        </div>

        {/* Quick Paste Importer */}
        {showImporter && (
          <div className="bg-indigo-50/60 border border-indigo-100 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-indigo-950 flex items-center gap-1.5">
                <Sparkles size={14} className="text-indigo-600" />
                Auto-completar desde Firebase Console o bloque .env
              </span>
            </div>
            <textarea
              rows={5}
              value={rawSnippet}
              onChange={(e) => setRawSnippet(e.target.value)}
              placeholder={`Pega aquí directamente el bloque de Firebase Console, por ejemplo:\nconst firebaseConfig = {\n  apiKey: "AIzaSy...",\n  authDomain: "mi-local.firebaseapp.com",\n  projectId: "mi-local",\n  storageBucket: "mi-local.firebasestorage.app",\n  messagingSenderId: "123456789",\n  appId: "1:123456789:web:abcdef"\n};`}
              className="w-full p-3 bg-white border border-indigo-200 rounded-xl text-xs font-mono text-slate-800 outline-none focus:border-indigo-500 resize-y"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              {importFeedback ? (
                <span className={`text-xs font-semibold ${importFeedback.type === 'ok' ? 'text-emerald-700' : 'text-rose-600'}`}>
                  {importFeedback.text}
                </span>
              ) : (
                <span className="text-[11px] text-indigo-700/80">
                  Acepta formato JS de Firebase, JSON o variables VITE_FIREBASE_*.
                </span>
              )}
              <button
                type="button"
                onClick={handleParseSnippet}
                disabled={!rawSnippet.trim()}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                Detectar y Rellenar Campos
              </button>
            </div>
          </div>
        )}

        {/* Fields Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Firebase Project ID <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              value={form.projectId}
              onChange={(e) => handleFieldChange('projectId', e.target.value)}
              placeholder="mi-restaurante-pos"
              className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-semibold text-slate-900 outline-none focus:border-slate-900 focus:bg-white transition-colors"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Firestore Database ID <span className="text-slate-400 font-normal">(Opcional)</span>
            </label>
            <input
              type="text"
              value={form.firestoreDatabaseId || ''}
              onChange={(e) => handleFieldChange('firestoreDatabaseId', e.target.value)}
              placeholder="(default) — déjalo vacío para la DB estándar"
              className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-semibold text-slate-900 outline-none focus:border-slate-900 focus:bg-white transition-colors"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Firebase Web API Key <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <input
                type={showApiKey ? 'text' : 'password'}
                value={form.apiKey}
                onChange={(e) => handleFieldChange('apiKey', e.target.value)}
                placeholder="AIzaSy..."
                className="w-full pl-3.5 pr-10 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-semibold text-slate-900 outline-none focus:border-slate-900 focus:bg-white transition-colors"
              />
              <button
                type="button"
                onClick={() => setShowApiKey((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                title={showApiKey ? 'Ocultar' : 'Mostrar'}
              >
                {showApiKey ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              App ID <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              value={form.appId}
              onChange={(e) => handleFieldChange('appId', e.target.value)}
              placeholder="1:1234567890:web:abcdef123456"
              className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-semibold text-slate-900 outline-none focus:border-slate-900 focus:bg-white transition-colors"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">Auth Domain</label>
            <input
              type="text"
              value={form.authDomain}
              onChange={(e) => handleFieldChange('authDomain', e.target.value)}
              placeholder="mi-restaurante-pos.firebaseapp.com"
              className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-semibold text-slate-900 outline-none focus:border-slate-900 focus:bg-white transition-colors"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">Storage Bucket</label>
            <input
              type="text"
              value={form.storageBucket}
              onChange={(e) => handleFieldChange('storageBucket', e.target.value)}
              placeholder="mi-restaurante-pos.firebasestorage.app"
              className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-semibold text-slate-900 outline-none focus:border-slate-900 focus:bg-white transition-colors"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">Messaging Sender ID</label>
            <input
              type="text"
              value={form.messagingSenderId}
              onChange={(e) => handleFieldChange('messagingSenderId', e.target.value)}
              placeholder="1234567890"
              className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-semibold text-slate-900 outline-none focus:border-slate-900 focus:bg-white transition-colors"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Measurement ID <span className="text-slate-400 font-normal">(Opcional)</span>
            </label>
            <input
              type="text"
              value={form.measurementId || ''}
              onChange={(e) => handleFieldChange('measurementId', e.target.value)}
              placeholder="G-XXXXXXXXXX"
              className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-semibold text-slate-900 outline-none focus:border-slate-900 focus:bg-white transition-colors"
            />
          </div>
        </div>

        {/* Live Test & Save Feedback */}
        {testResult && (
          <div
            className={`p-4 rounded-2xl border flex items-start gap-3 ${
              testResult.ok
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            {testResult.ok ? (
              <CheckCircle2 size={18} className="text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle size={18} className="text-rose-600 shrink-0 mt-0.5" />
            )}
            <div className="text-xs">
              <p className="font-extrabold">{testResult.message}</p>
              {testResult.details && <p className="mt-1 opacity-80 font-mono text-[11px]">{testResult.details}</p>}
            </div>
          </div>
        )}

        {saveMessage && (
          <div
            className={`p-3.5 rounded-2xl border text-xs font-bold flex items-center gap-2.5 ${
              saveMessage.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {saveMessage.type === 'ok' ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
            <span>{saveMessage.text}</span>
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            {activeFirebaseConfigSource === 'local_override' && !confirmReset && (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="px-3.5 py-2.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer"
              >
                <RotateCcw size={14} />
                <span>Restaurar ({envFallback ? 'Vercel Env' : defaultFallback.projectId})</span>
              </button>
            )}

            {confirmReset && (
              <div className="flex items-center gap-2 bg-rose-50 border border-rose-200 px-3 py-1.5 rounded-xl">
                <span className="text-xs font-bold text-rose-800">¿Restaurar y recargar?</span>
                <button
                  type="button"
                  onClick={handleRestoreDefault}
                  className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[11px] font-bold cursor-pointer"
                >
                  Sí, restaurar
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="px-2.5 py-1 bg-white text-slate-600 rounded-lg text-[11px] font-bold border border-slate-200 cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => handleTestConnection(form)}
              disabled={isTesting || !form.projectId.trim() || !form.apiKey.trim()}
              className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors disabled:opacity-40 cursor-pointer"
            >
              <RefreshCw size={14} className={isTesting ? 'animate-spin' : ''} />
              <span>Probar Credenciales</span>
            </button>

            <button
              type="button"
              onClick={handleSaveAndReconnect}
              disabled={!form.projectId.trim() || !form.apiKey.trim() || !form.appId.trim()}
              style={{ backgroundColor: brandColor }}
              className="px-5 py-2.5 text-white rounded-xl text-xs font-extrabold flex items-center gap-2 shadow-md hover:opacity-95 transition-all disabled:opacity-40 cursor-pointer"
            >
              <Save size={14} />
              <span>{hasUnsavedChanges ? 'Guardar y Reconectar' : 'Aplicar en Este Dispositivo'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Multi-Vercel Deployment Export Card */}
      <div className="bg-slate-900 text-white rounded-[32px] p-6 sm:p-8 shadow-sm space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/10 text-emerald-300 text-[10px] font-extrabold uppercase tracking-wider mb-2">
              <Globe size={12} />
              <span>Multi-Restaurante · Mismo Repositorio GitHub en Vercel</span>
            </div>
            <h4 className="text-base font-extrabold text-white">
              Variables de Entorno para Despliegue en Vercel
            </h4>
            <p className="text-xs text-slate-300 mt-1 leading-relaxed max-w-2xl">
              Guardar arriba conecta <strong className="text-white">este navegador</strong> de inmediato (perfecto para pruebas o un terminal fijo). Para que <strong className="text-white">todos los celulares de clientes (QR/Delivery) y personal</strong> en un nuevo despliegue de Vercel se conecten automáticamente a esta base de datos, copia este bloque y pégalo en <span className="font-mono text-emerald-300">Vercel → Settings → Environment Variables</span> y haz <strong>Redeploy</strong>.
            </p>
          </div>
        </div>

        <pre className="bg-black/40 border border-white/10 rounded-2xl p-4 text-[11px] font-mono text-emerald-200 overflow-x-auto leading-relaxed">
          {envBlockPreview}
        </pre>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-[11px] text-slate-400">
            <ShieldCheck size={14} className="text-emerald-400 shrink-0" />
            <span>Prioridad de conexión: Ajuste Local → Variables Vercel → Archivo por defecto.</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopySingleJson}
              className="px-3.5 py-2.5 bg-white/10 hover:bg-white/15 text-white rounded-xl text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer"
            >
              {copiedMode === 'json' ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
              <span>{copiedMode === 'json' ? 'JSON Copiado' : 'Copiar 1 Variable JSON'}</span>
            </button>

            <button
              type="button"
              onClick={handleCopyVercelEnv}
              className="px-4 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-xl text-xs font-extrabold flex items-center gap-2 transition-colors cursor-pointer"
            >
              {copiedMode === 'env' ? <Check size={14} /> : <Copy size={14} />}
              <span>{copiedMode === 'env' ? '¡Copiado para Vercel!' : 'Copiar Bloque .env para Vercel'}</span>
            </button>
          </div>
        </div>

        <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
          <span>
            Recuerda habilitar <strong className="text-slate-200">Firestore Database</strong> y publicar tus <strong className="text-slate-200">firestore.rules</strong> en el proyecto Firebase del nuevo restaurante.
          </span>
          {form.projectId.trim() && (
            <a
              href={`https://console.firebase.google.com/project/${encodeURIComponent(form.projectId.trim())}/firestore`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-emerald-300 hover:text-emerald-200 font-bold"
            >
              <span>Abrir Firestore Console</span>
              <ExternalLink size={12} />
            </a>
          )}
        </div>
      </div>

      {/* Operational Sales & Cash Reset Card (Admin-only — preserves Inventory, Menu & Settings) */}
      {isAdmin && (
        <div className="bg-white rounded-[32px] p-6 sm:p-8 shadow-sm border border-rose-200/80 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-rose-100">
            <div className="flex items-start gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-rose-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                <Trash2 size={21} />
              </div>
              <div>
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-extrabold uppercase tracking-wider mb-1.5">
                  <ShieldAlert size={11} />
                  <span>Zona Administrativa · Inicio desde Cero</span>
                </div>
                <h4 className="text-lg font-extrabold text-slate-900 tracking-tight">
                  Reiniciar Ventas, Caja y Finanzas
                </h4>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed max-w-2xl">
                  Limpia todas las ventas, comandas, turnos de caja, movimientos contables y reportes fiscales para iniciar operaciones en cero — <strong className="text-emerald-700">sin tocar tu inventario, menú, recetas, mesas ni configuración</strong>.
                </p>
              </div>
            </div>
          </div>

          {/* Clear comparison: What gets cleared vs what stays intact */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-rose-50/60 border border-rose-200/70 rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-extrabold text-rose-900">
                <Trash2 size={14} className="text-rose-600 shrink-0" />
                <span>Se eliminará / pondrá en $0.00</span>
              </div>
              <ul className="space-y-1.5 text-[11px] text-rose-900/85 font-medium leading-snug">
                <li>• Ventas, facturas y cobros registrados (<span className="font-mono">transactions</span>)</li>
                <li>• Comandas, pedidos delivery/salón y subcuentas (<span className="font-mono">sessions, orders</span>)</li>
                <li>• Turnos de caja, movimientos y arqueos Z (<span className="font-mono">cashShifts</span>)</li>
                <li>• Libro Mayor, ingresos, egresos, CxP y transferencias (<span className="font-mono">finance_entries, supplier_bills, account_transfers</span>)</li>
                <li>• Abonos de clientes y reportes fiscales SENIAT (<span className="font-mono">client_abono_ledger, seniat_*</span>)</li>
                <li>• Mesas del salón liberadas a estado <strong>Disponible</strong></li>
              </ul>
            </div>

            <div className="bg-emerald-50/60 border border-emerald-200/70 rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-extrabold text-emerald-900">
                <Package size={14} className="text-emerald-600 shrink-0" />
                <span>Se conserva 100% intacto</span>
              </div>
              <ul className="space-y-1.5 text-[11px] text-emerald-900/85 font-medium leading-snug">
                <li>• <strong>Todo el Inventario</strong>: stock actual, costos, kardex, producciones y mermas</li>
                <li>• <strong>Menú completo</strong>: platos, precios, fotos, extras, combos y recetas</li>
                <li>• <strong>Mesas y códigos QR</strong> configurados en el salón</li>
                <li>• <strong>Personal y Nómina</strong>: empleados, PINs, horarios y asistencias</li>
                <li>• <strong>Configuración</strong>: tasa BCV, métodos de pago, zonas delivery y marca</li>
                <li>• <strong>Bitácora de Auditoría</strong> (se registrará quién ejecutó el reinicio)</li>
              </ul>
            </div>
          </div>

          {/* Optional Reset Switches */}
          <div className="bg-slate-50 border border-slate-200/70 rounded-2xl p-4 space-y-3">
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 block">
              Opciones adicionales del reinicio
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white border border-slate-200/80 cursor-pointer hover:border-slate-300 transition-colors">
                <input
                  type="checkbox"
                  checked={resetOptions.resetClientBalances}
                  disabled={resetOptions.clearClientsDirectory}
                  onChange={(e) => setResetOptions(prev => ({ ...prev, resetClientBalances: e.target.checked }))}
                  className="mt-0.5 accent-rose-600 cursor-pointer"
                />
                <span className="text-xs text-slate-700 leading-snug">
                  <strong className="block text-slate-900">Reiniciar saldos de clientes CRM a $0.00</strong>
                  <span className="text-[11px] text-slate-500">Limpia deudas (CxC) y saldos a favor conservando nombres y teléfonos.</span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white border border-slate-200/80 cursor-pointer hover:border-slate-300 transition-colors">
                <input
                  type="checkbox"
                  checked={resetOptions.resetAccountInitialBalances}
                  onChange={(e) => setResetOptions(prev => ({ ...prev, resetAccountInitialBalances: e.target.checked }))}
                  className="mt-0.5 accent-rose-600 cursor-pointer"
                />
                <span className="text-xs text-slate-700 leading-snug">
                  <strong className="block text-slate-900">Poner saldo inicial de cuentas en $0.00</strong>
                  <span className="text-[11px] text-slate-500">Conserva tus bancos y cajas configurados, pero inicia sus saldos en cero.</span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white border border-slate-200/80 cursor-pointer hover:border-slate-300 transition-colors">
                <input
                  type="checkbox"
                  checked={resetOptions.clearFeedback}
                  onChange={(e) => setResetOptions(prev => ({ ...prev, clearFeedback: e.target.checked }))}
                  className="mt-0.5 accent-rose-600 cursor-pointer"
                />
                <span className="text-xs text-slate-700 leading-snug">
                  <strong className="block text-slate-900">Borrar reseñas / feedback de pedidos</strong>
                  <span className="text-[11px] text-slate-500">Elimina calificaciones de comensales de pruebas o períodos anteriores.</span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white border border-slate-200/80 cursor-pointer hover:border-rose-300 transition-colors">
                <input
                  type="checkbox"
                  checked={resetOptions.clearClientsDirectory}
                  onChange={(e) =>
                    setResetOptions(prev => ({
                      ...prev,
                      clearClientsDirectory: e.target.checked,
                      resetClientBalances: e.target.checked ? true : prev.resetClientBalances,
                    }))
                  }
                  className="mt-0.5 accent-rose-600 cursor-pointer"
                />
                <span className="text-xs text-slate-700 leading-snug">
                  <strong className="block text-rose-800">Eliminar también directorio de clientes CRM</strong>
                  <span className="text-[11px] text-slate-500">Opcional: borra por completo los perfiles de clientes registrados.</span>
                </span>
              </label>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2 text-[11px] text-slate-500">
              <Lock size={13} className="text-rose-500 shrink-0" />
              <span>Requiere frase de confirmación y verificación de PIN de Administrador. Acción irreversible.</span>
            </div>

            <button
              type="button"
              onClick={handleOpenSalesResetModal}
              className="px-5 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 shadow-sm transition-all shrink-0 cursor-pointer"
            >
              <Trash2 size={14} />
              <span>Reiniciar Ventas y Caja desde Cero</span>
            </button>
          </div>
        </div>
      )}

      {/* Custom In-App Confirmation & Execution Modal */}
      {isResetModalOpen && (
        <div
          className="fixed inset-0 z-[120] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            if (!isRunningSalesReset) setIsResetModalOpen(false);
          }}
        >
          <div
            className="bg-white w-full max-w-lg rounded-3xl shadow-2xl border border-slate-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-6 py-5 bg-rose-50 border-b border-rose-100 flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-2xl bg-rose-600 text-white flex items-center justify-center shrink-0">
                  <ShieldAlert size={20} />
                </div>
                <div>
                  <h4 className="text-base font-extrabold text-slate-900">
                    Confirmar Reinicio de Ventas y Caja
                  </h4>
                  <p className="text-[11px] text-rose-800/80 font-mono mt-0.5 break-all">
                    Proyecto: {activeFirebaseConfig.projectId} · DB: {activeFirebaseConfig.firestoreDatabaseId || '(default)'}
                  </p>
                </div>
              </div>
              {!isRunningSalesReset && (
                <button
                  type="button"
                  onClick={() => setIsResetModalOpen(false)}
                  className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-white/80 cursor-pointer"
                  aria-label="Cerrar"
                >
                  <X size={18} />
                </button>
              )}
            </div>

            {/* Modal Body */}
            <div className="p-6 space-y-5 max-h-[78vh] overflow-y-auto">
              {/* Result View */}
              {resetResult ? (
                <div className="space-y-4">
                  <div
                    className={`p-4 rounded-2xl border flex items-start gap-3 ${
                      resetResult.success
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-amber-50 border-amber-200 text-amber-900'
                    }`}
                  >
                    {resetResult.success ? (
                      <CheckCircle2 size={20} className="text-emerald-600 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle size={20} className="text-amber-600 shrink-0 mt-0.5" />
                    )}
                    <div className="text-xs space-y-1">
                      <p className="font-extrabold">
                        {resetResult.success
                          ? '¡Reinicio completado con éxito!'
                          : 'Reinicio completado parcialmente (reglas de seguridad activas)'}
                      </p>
                      <p className="leading-relaxed">
                        Se eliminaron <strong>{resetResult.totalDeleted}</strong> registros operativos/financieros y se reiniciaron{' '}
                        <strong>{resetResult.totalReset}</strong> entidades (mesas/saldos). Tu <strong>Inventario, Menú y Configuración</strong> quedaron intactos.
                      </p>
                    </div>
                  </div>

                  {resetResult.blockedCollections.length > 0 && (
                    <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-900 space-y-1.5">
                      <p className="font-extrabold">Colecciones bloqueadas por Reglas de Firestore:</p>
                      <p className="font-mono text-[11px] bg-white/80 px-2.5 py-1.5 rounded-lg border border-rose-200">
                        {resetResult.blockedCollections.join(', ')}
                      </p>
                      <p className="text-[11px] leading-relaxed">
                        Estas colecciones estaban protegidas contra borrado en las reglas desplegadas anteriormente. Publica el archivo <span className="font-mono font-bold">firestore.rules</span> actualizado en Firebase Console y vuelve a ejecutar el reinicio para limpiar los registros restantes.
                      </p>
                    </div>
                  )}

                  <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 space-y-2">
                    <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 block">
                      Detalle del Reinicio
                    </span>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="flex justify-between bg-white px-3 py-2 rounded-xl border border-slate-100">
                        <span className="text-slate-600">Ventas / Facturas</span>
                        <span className="font-mono font-bold text-slate-900">{resetResult.deletedCounts.transactions || 0}</span>
                      </div>
                      <div className="flex justify-between bg-white px-3 py-2 rounded-xl border border-slate-100">
                        <span className="text-slate-600">Comandas / Pedidos</span>
                        <span className="font-mono font-bold text-slate-900">
                          {(resetResult.deletedCounts.sessions || 0) + (resetResult.deletedCounts.orders || 0)}
                        </span>
                      </div>
                      <div className="flex justify-between bg-white px-3 py-2 rounded-xl border border-slate-100">
                        <span className="text-slate-600">Turnos de Caja</span>
                        <span className="font-mono font-bold text-slate-900">{resetResult.deletedCounts.cashShifts || 0}</span>
                      </div>
                      <div className="flex justify-between bg-white px-3 py-2 rounded-xl border border-slate-100">
                        <span className="text-slate-600">Libro Mayor / Finanzas</span>
                        <span className="font-mono font-bold text-slate-900">
                          {(resetResult.deletedCounts.finance_entries || 0) +
                            (resetResult.deletedCounts.supplier_bills || 0) +
                            (resetResult.deletedCounts.account_transfers || 0)}
                        </span>
                      </div>
                      <div className="flex justify-between bg-white px-3 py-2 rounded-xl border border-slate-100">
                        <span className="text-slate-600">Mesas Liberadas</span>
                        <span className="font-mono font-bold text-emerald-700">{resetResult.resetCounts.tables || 0}</span>
                      </div>
                      <div className="flex justify-between bg-white px-3 py-2 rounded-xl border border-slate-100">
                        <span className="text-slate-600">Inventario / Menú</span>
                        <span className="font-bold text-emerald-700">Intacto</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2.5 pt-2">
                    <button
                      type="button"
                      onClick={() => setIsResetModalOpen(false)}
                      className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer"
                    >
                      Cerrar
                    </button>
                    <button
                      type="button"
                      onClick={() => window.location.reload()}
                      className="px-5 py-2.5 bg-slate-900 hover:bg-black text-white rounded-xl text-xs font-extrabold flex items-center gap-2 cursor-pointer"
                    >
                      <RefreshCw size={14} />
                      <span>Recargar Sistema</span>
                    </button>
                  </div>
                </div>
              ) : isRunningSalesReset ? (
                /* Live Progress View */
                <div className="py-6 space-y-4 text-center">
                  <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
                    <Loader2 size={24} className="animate-spin" />
                  </div>
                  <div>
                    <p className="text-sm font-extrabold text-slate-900">
                      Limpiando ventas, caja y movimientos financieros...
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      {resetProgress?.label || 'Verificando credenciales de administrador...'}
                    </p>
                  </div>
                  {resetProgress && (
                    <div className="space-y-1.5 max-w-sm mx-auto">
                      <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-rose-600 transition-all duration-300 rounded-full"
                          style={{ width: `${Math.round((resetProgress.step / Math.max(1, resetProgress.totalSteps)) * 100)}%` }}
                        />
                      </div>
                      <span className="text-[11px] font-mono font-bold text-slate-500 block">
                        Paso {resetProgress.step} de {resetProgress.totalSteps}
                      </span>
                    </div>
                  )}
                  <p className="text-[11px] text-amber-700 font-semibold">
                    No cierres esta ventana hasta que finalice el proceso.
                  </p>
                </div>
              ) : (
                /* Verification Form View */
                <form onSubmit={handleConfirmSalesReset} className="space-y-4">
                  {/* Live Record Count Preview */}
                  <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                        Registros detectados actualmente
                      </span>
                      {isLoadingCounts && <Loader2 size={13} className="animate-spin text-slate-400" />}
                    </div>
                    {previewCounts ? (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                        <div className="bg-white border border-slate-100 rounded-xl p-2">
                          <span className="text-sm font-black font-mono text-rose-700 block">{previewCounts.transactions}</span>
                          <span className="text-[10px] font-bold text-slate-500">Ventas</span>
                        </div>
                        <div className="bg-white border border-slate-100 rounded-xl p-2">
                          <span className="text-sm font-black font-mono text-rose-700 block">
                            {previewCounts.sessions + previewCounts.orders}
                          </span>
                          <span className="text-[10px] font-bold text-slate-500">Comandas</span>
                        </div>
                        <div className="bg-white border border-slate-100 rounded-xl p-2">
                          <span className="text-sm font-black font-mono text-rose-700 block">{previewCounts.cashShifts}</span>
                          <span className="text-[10px] font-bold text-slate-500">Turnos Caja</span>
                        </div>
                        <div className="bg-white border border-slate-100 rounded-xl p-2">
                          <span className="text-sm font-black font-mono text-rose-700 block">
                            {previewCounts.financeEntries + previewCounts.supplierBills + previewCounts.accountTransfers}
                          </span>
                          <span className="text-[10px] font-bold text-slate-500">Mov. Finanzas</span>
                        </div>
                      </div>
                    ) : (
                      <p className="text-[11px] text-slate-500">
                        {isLoadingCounts ? 'Contando registros en Firestore...' : 'Listo para limpiar registros operativos y financieros.'}
                      </p>
                    )}
                    <p className="text-[11px] text-emerald-700 font-bold flex items-center gap-1.5 pt-1">
                      <Package size={13} className="shrink-0" />
                      <span>Tu inventario, recetas, menú y configuración NO serán modificados.</span>
                    </p>
                  </div>

                  {/* Confirmation Phrase */}
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      1. Escribe <span className="font-mono text-rose-600 bg-rose-50 px-1.5 py-0.5 rounded">REINICIAR VENTAS</span> para confirmar
                    </label>
                    <input
                      type="text"
                      value={resetConfirmPhrase}
                      onChange={(e) => {
                        setResetConfirmPhrase(e.target.value);
                        setResetAuthError(null);
                      }}
                      placeholder="REINICIAR VENTAS"
                      autoComplete="off"
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-900 outline-none focus:border-rose-500 focus:bg-white uppercase"
                    />
                  </div>

                  {/* Admin Credentials Re-Verification */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">
                        2. Correo de Administrador
                      </label>
                      <input
                        type="email"
                        required
                        value={resetAdminEmail}
                        onChange={(e) => {
                          setResetAdminEmail(e.target.value);
                          setResetAuthError(null);
                        }}
                        placeholder="admin@..."
                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 outline-none focus:border-slate-900 focus:bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">
                        3. PIN de Administrador
                      </label>
                      <input
                        type="password"
                        required
                        inputMode="numeric"
                        value={resetAdminPin}
                        onChange={(e) => {
                          setResetAdminPin(e.target.value);
                          setResetAuthError(null);
                        }}
                        placeholder="••••"
                        autoComplete="current-password"
                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-900 outline-none focus:border-slate-900 focus:bg-white"
                      />
                    </div>
                  </div>

                  {resetAuthError && (
                    <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2">
                      <AlertTriangle size={15} className="shrink-0 text-rose-600" />
                      <span>{resetAuthError}</span>
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => setIsResetModalOpen(false)}
                      className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={
                        resetConfirmPhrase.trim().toUpperCase() !== 'REINICIAR VENTAS' ||
                        !resetAdminEmail.trim() ||
                        resetAdminPin.trim().length < 4
                      }
                      className="px-5 py-2.5 bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white rounded-xl text-xs font-extrabold flex items-center gap-2 shadow-sm transition-all cursor-pointer"
                    >
                      <Trash2 size={14} />
                      <span>Confirmar y Borrar Ventas/Caja</span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
