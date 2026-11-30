import React from 'react';
import { motion } from 'framer-motion';
import { Keyboard, ArrowLeft } from 'lucide-react';

interface KeyboardShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onViewChange?: (view: string) => void;
}

export default function KeyboardShortcutsModal({ isOpen, onClose }: KeyboardShortcutsModalProps) {
  if (!isOpen) return null;

  const sections = [
    {
      title: 'Búsqueda y Sistema Global',
      color: 'border-amber-500 text-amber-600 bg-amber-50',
      shortcuts: [
        { keys: ['Ctrl', 'K'], label: 'Abrir Buscador Global (Omni-Search)' },
        { keys: ['?'], label: 'Abrir esta Guía de Atajos' },
        { keys: ['Esc'], label: 'Cerrar Buscador o Paneles' },
      ]
    },
    {
      title: 'Navegación Rápida a Módulos',
      color: 'border-blue-500 text-blue-600 bg-blue-50',
      shortcuts: [
        { keys: ['Alt', '1'], label: 'Ir a Dashboard Principal' },
        { keys: ['Alt', '2'], label: 'Ir a Caja & Punto de Venta (POS)' },
        { keys: ['Alt', '3'], label: 'Ir a Mesero & Salón de Mesas' },
        { keys: ['Alt', '4'], label: 'Ir a Cocina (KDS Pantalla)' },
        { keys: ['Alt', '5'], label: 'Ir a Finanzas (CxC, CxP, P&L)' },
        { keys: ['Alt', '6'], label: 'Ir a Inventario & Insumos' },
        { keys: ['Alt', '7'], label: 'Ir a CRM Clientes & Deudas' },
        { keys: ['Alt', '8'], label: 'Ir a Personal & Asistencia' },
        { keys: ['Alt', '9'], label: 'Ir a Ajustes del Sistema' },
      ]
    },
    {
      title: 'Centro de Control & Monitoreo',
      color: 'border-emerald-500 text-emerald-600 bg-emerald-50',
      shortcuts: [
        { keys: ['Ctrl', 'Shift', 'A'], label: 'Abrir Panel de Notificaciones' },
        { keys: ['Ctrl', 'Shift', 'C'], label: 'Abrir Panel de Casos y Favoritos' },
        { keys: ['Ctrl', 'M'], label: 'Fichaje de Asistencia (Mi Turno)' },
      ]
    },
    {
      title: 'Navegación dentro de Listas y Buscador',
      color: 'border-purple-500 text-purple-600 bg-purple-50',
      shortcuts: [
        { keys: ['↑', '↓'], label: 'Mover selección arriba/abajo' },
        { keys: ['Enter'], label: 'Confirmar y abrir elemento seleccionado' },
      ]
    }
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="max-w-5xl w-full mx-auto space-y-5 pb-10"
    >
      <div className="flex items-center justify-between gap-4 bg-white px-5 py-4 rounded-2xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-colors cursor-pointer"
          >
            <ArrowLeft size={14} /> Volver
          </button>
          <div className="w-9 h-9 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
            <Keyboard size={18} />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-black text-slate-900 flex items-center gap-2">
              Atajos de Teclado del Sistema
            </h2>
            <p className="text-xs text-slate-400">
              Navega y opera a alta velocidad sin levantar las manos del teclado.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 bg-slate-900 text-white rounded-xl font-bold hover:bg-slate-800 transition-colors text-xs cursor-pointer"
        >
          Entendido
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {sections.map((section, idx) => (
          <div key={idx} className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs">
            <div className="flex items-center gap-2 mb-3">
              <div className={`w-2 h-2 rounded-full border-2 ${section.color}`} />
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-700">
                {section.title}
              </h3>
            </div>

            <div className="space-y-2.5">
              {section.shortcuts.map((sc, sIdx) => (
                <div 
                  key={sIdx} 
                  className="flex items-center justify-between text-xs py-1 px-1.5 rounded-lg hover:bg-slate-50 transition-colors"
                >
                  <span className="text-slate-600 font-medium">
                    {sc.label}
                  </span>
                  <div className="flex items-center gap-1 shrink-0 ml-2">
                    {sc.keys.map((k, kIdx) => (
                      <React.Fragment key={kIdx}>
                        <kbd className="px-2 py-1 bg-slate-100 border border-slate-300 rounded-md font-mono font-bold text-[11px] text-slate-800 shadow-2xs">
                          {k}
                        </kbd>
                        {kIdx < sc.keys.length - 1 && (
                          <span className="text-slate-400 font-bold text-[10px]">+</span>
                        )}
                      </React.Fragment>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </motion.div>
  );
}
