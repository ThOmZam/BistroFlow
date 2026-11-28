import React, { useState, useEffect } from 'react';
import { Terminal, Clock, User, Filter, Search, Activity, Shield, Code, Server, FileDown, FileText } from 'lucide-react';
import { collection, onSnapshot, query, orderBy, limit } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { motion } from 'motion/react';
import { jsPDF } from 'jspdf';
import ERPPageHeader from '../components/ERPPageHeader';

export default function KernelView() {
  const [logs, setLogs] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [filterType, setFilterType] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');

  useEffect(() => {
    // Assuming we have an 'activity_logs' collection.
    const q = query(collection(db, 'activity_logs'), orderBy('timestamp', 'desc'), limit(500));
    const unsub = onSnapshot(q, (snap) => {
      const parsedLogs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      setLogs(parsedLogs);
      setIsLoading(false);
    });
    return () => unsub();
  }, []);

  const filteredLogs = logs.filter(log => {
    if (filterType !== 'all' && log.type !== filterType) return false;
    if (searchTerm && !JSON.stringify(log).toLowerCase().includes(searchTerm.toLowerCase())) return false;
    return true;
  });

  const handleExportCSV = () => {
    if (filteredLogs.length === 0) {
      alert('No hay registros de kernel para exportar.');
      return;
    }

    const headers = ['Timestamp', 'Tipo', 'Actor', 'Cargo', 'Acción', 'Detalles', 'Metadatos'];
    const rows = filteredLogs.map(log => {
      const timestamp = new Date(log.timestamp).toISOString();
      const type = log.type || 'system';
      const actor = log.actorName || 'System';
      const role = log.actorRole || '';
      const action = log.action || '';
      const details = log.details || '';
      const metadata = log.metadata ? JSON.stringify(log.metadata) : '';

      return [timestamp, type, actor, role, action, details, metadata].map(field => {
        const escaped = String(field).replace(/"/g, '""');
        return `"${escaped}"`;
      });
    });

    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map(e => e.join(','))].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `Kernel_Audit_Log_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportPDF = () => {
    if (filteredLogs.length === 0) {
      alert('No hay registros de kernel para exportar.');
      return;
    }

    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4'
    });

    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const margin = 15;
    const contentWidth = pageWidth - (margin * 2);

    let y = margin;
    let pageNum = 1;

    const addHeader = () => {
      // Header Background
      doc.setFillColor(15, 23, 42); // slate-900
      doc.rect(0, 0, pageWidth, 40, 'F');

      // Title
      doc.setTextColor(52, 211, 153); // emerald-400
      doc.setFont("Helvetica", "bold");
      doc.setFontSize(18);
      doc.text("SYSTEM KERNEL AUDIT REPORT", margin, 15);

      // Metadata
      doc.setTextColor(241, 245, 249); // slate-100
      doc.setFont("Helvetica", "normal");
      doc.setFontSize(9);
      doc.text(`Generado: ${new Date().toLocaleString('es-ES')}`, margin, 23);
      doc.text(`Filtro Activo: ${filterType.toUpperCase()} | Total Registros: ${filteredLogs.length}`, margin, 28);

      // Table Headers
      doc.setFillColor(30, 41, 59); // slate-800
      doc.rect(margin, 35, contentWidth, 8, 'F');

      doc.setTextColor(255, 255, 255);
      doc.setFont("Helvetica", "bold");
      doc.setFontSize(8);

      doc.text("FECHA/HORA", margin + 2, 40);
      doc.text("CATEGORÍA", margin + 37, 40);
      doc.text("ACTOR / CARGO", margin + 59, 40);
      doc.text("ACCIÓN & DETALLES", margin + 96, 40);

      y = 48;
    };

    addHeader();

    filteredLogs.forEach((log) => {
      if (y > pageHeight - margin - 15) {
        doc.setTextColor(148, 163, 184);
        doc.setFont("Helvetica", "normal");
        doc.setFontSize(8);
        doc.text(`Página ${pageNum}`, pageWidth / 2, pageHeight - 10, { align: 'center' });

        doc.addPage();
        pageNum++;
        addHeader();
      }

      const timestampStr = new Date(log.timestamp).toLocaleString('es-ES', {
        month: 'short', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit'
      });
      const typeStr = (log.type || 'system').toUpperCase();
      
      const actorStr = log.actorRole && log.actorRole.toLowerCase() !== (log.actorName || '').toLowerCase()
        ? `${log.actorName || 'System'} (${log.actorRole})`
        : (log.actorName || 'System');
      const actionDetailsStr = `${log.action || ''} - ${log.details || ''}`;

      doc.setFont("Helvetica", "normal");
      doc.setFontSize(8);

      const textLines = doc.splitTextToSize(actionDetailsStr, 80);
      const rowHeight = Math.max(6, textLines.length * 4 + 2);

      // Faint alternating backgrounds
      doc.setFillColor(248, 250, 252); // slate-50
      doc.rect(margin, y - 3, contentWidth, rowHeight, 'F');

      doc.setTextColor(71, 85, 105); // slate-600
      doc.text(timestampStr, margin + 2, y + 1);

      // Category color coding
      if (log.type === 'auth') doc.setTextColor(147, 51, 234); // purple-600
      else if (log.type === 'order') doc.setTextColor(5, 150, 105); // emerald-600
      else if (log.type === 'finance') doc.setTextColor(217, 119, 6); // amber-600
      else if (log.type === 'system') doc.setTextColor(225, 29, 72); // rose-600
      else doc.setTextColor(71, 85, 105);
      doc.text(typeStr, margin + 37, y + 1);

      doc.setTextColor(15, 23, 42); // slate-900
      doc.setFont("Helvetica", "bold");
      doc.text(actorStr, margin + 59, y + 1);

      doc.setFont("Helvetica", "normal");
      doc.setTextColor(51, 65, 85); // slate-700
      textLines.forEach((line: string, index: number) => {
        doc.text(line, margin + 96, y + 1 + (index * 4));
      });

      // Bottom boundary line for row
      doc.setDrawColor(241, 245, 249); // slate-100
      doc.line(margin, y - 3 + rowHeight, margin + contentWidth, y - 3 + rowHeight);

      y += rowHeight;
    });

    // Final page footer
    doc.setTextColor(148, 163, 184);
    doc.setFont("Helvetica", "normal");
    doc.setFontSize(8);
    doc.text(`Página ${pageNum}`, pageWidth / 2, pageHeight - 10, { align: 'center' });

    doc.save(`Kernel_Audit_Log_${new Date().toISOString().split('T')[0]}.pdf`);
  };

  const getLogIcon = (type: string) => {
    switch (type) {
      case 'auth': return <Shield size={15} className="text-purple-600" />;
      case 'order': return <Activity size={15} className="text-emerald-600" />;
      case 'finance': return <Activity size={15} className="text-amber-600" />;
      case 'system': return <Server size={15} className="text-rose-600" />;
      default: return <Code size={15} className="text-slate-500" />;
    }
  };

  const getLogBadgeStyle = (type: string) => {
    switch (type) {
      case 'auth': return 'bg-purple-50 text-purple-700 border-purple-100';
      case 'order': return 'bg-emerald-50 text-emerald-700 border-emerald-100';
      case 'finance': return 'bg-amber-50 text-amber-700 border-amber-100';
      case 'system': return 'bg-rose-50 text-rose-700 border-rose-100';
      default: return 'bg-slate-100 text-slate-600 border-slate-200';
    }
  };

  const getLogLabel = (type: string) => {
    switch (type) {
      case 'auth': return 'Acceso';
      case 'order': return 'Pedidos';
      case 'finance': return 'Finanzas';
      case 'system': return 'Sistema';
      default: return 'Evento';
    }
  };

  return (
    <div className="w-full flex-1 flex flex-col space-y-5 pb-16 min-h-full">
      <ERPPageHeader
        icon={<Shield size={20} />}
        title="Bitácora de Auditoría"
        subtitle="Trazabilidad forense global · Registro de operaciones y seguridad"
        actions={
          <>
            <button
              onClick={handleExportCSV}
              className="flex items-center gap-2 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold px-3.5 py-2 rounded-xl border border-slate-200/80 shadow-2xs transition-colors cursor-pointer"
            >
              <FileDown size={14} className="text-slate-500" />
              <span>Exportar CSV</span>
            </button>
            <button
              onClick={handleExportPDF}
              className="flex items-center gap-2 btn-brand text-xs font-bold px-4 py-2 rounded-xl transition-all cursor-pointer"
            >
              <FileText size={14} />
              <span>Exportar PDF</span>
            </button>
          </>
        }
      />

      {/* Light Enterprise Filter Toolbar */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-3.5 sm:p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Buscar por usuario, acción, detalle o fecha..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full bg-slate-50/80 text-slate-800 text-xs sm:text-sm font-medium border border-slate-200/80 rounded-xl pl-10 pr-4 py-2 focus:bg-white focus:outline-none focus:border-blue-500 placeholder:text-slate-400 transition-colors"
          />
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <select
            value={filterType}
            onChange={(e) => setFilterType(e.target.value)}
            className="bg-slate-50 text-slate-700 text-xs font-bold border border-slate-200/80 rounded-xl px-3.5 py-2 focus:outline-none focus:border-blue-500 cursor-pointer"
          >
            <option value="all">Todos los eventos</option>
            <option value="order">Pedidos y Mesas</option>
            <option value="finance">Finanzas y Caja</option>
            <option value="auth">Sesiones y Acceso</option>
            <option value="system">Configuración del Sistema</option>
          </select>

          <span className="text-xs font-bold text-slate-400 bg-slate-50 border border-slate-200/70 px-3 py-2 rounded-xl tabular-nums">
            {filteredLogs.length} {filteredLogs.length === 1 ? 'registro' : 'registros'}
          </span>
        </div>
      </div>

      {/* Audit Event Cards */}
      <div className="flex-1">
        {isLoading ? (
          <div className="bg-white rounded-2xl border border-slate-200/80 p-16 text-center text-slate-400 text-xs font-semibold">
            Cargando registros de auditoría...
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200/80 p-16 text-center text-slate-400 text-xs font-semibold">
            No se encontraron registros que coincidan con el filtro seleccionado.
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredLogs.map((log) => (
              <div
                key={log.id}
                className="bg-white rounded-2xl border border-slate-200/80 hover:border-slate-300 p-4 shadow-2xs transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${getLogBadgeStyle(log.type || 'system')}`}>
                    {getLogIcon(log.type || 'system')}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-md border ${getLogBadgeStyle(log.type || 'system')}`}>
                        {getLogLabel(log.type || 'system')}
                      </span>
                      <span className="text-xs sm:text-sm font-bold text-slate-900">
                        {log.action || 'Evento registrado'}
                      </span>
                    </div>
                    {log.details && (
                      <p className="text-xs text-slate-600 mt-1 break-words leading-relaxed">
                        {log.details}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-2 mt-1.5 text-[11px] text-slate-400 font-medium">
                      <span className="inline-flex items-center gap-1 font-semibold text-slate-600">
                        <User size={11} className="text-slate-400" />
                        {log.actorName || 'Sistema'}
                      </span>
                      {log.actorRole && log.actorRole.toLowerCase() !== (log.actorName || '').toLowerCase() && (
                        <span className="text-[10px] font-bold uppercase tracking-wider bg-slate-100 text-slate-500 px-1.5 py-0.5 rounded-md">
                          {log.actorRole}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-400 shrink-0 self-end sm:self-center bg-slate-50 border border-slate-100 px-2.5 py-1.5 rounded-lg tabular-nums">
                  <Clock size={12} className="text-slate-400" />
                  <span>
                    {new Date(log.timestamp).toLocaleString('es-ES', {
                      month: 'short',
                      day: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit'
                    })}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
