import React, { ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
}

export class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      errorInfo: null
    };
  }

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error, errorInfo: null };
  }

  public override componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Unhandled React Error in ErrorBoundary:', error, errorInfo);
    this.setState({ error, errorInfo });
  }

  private handleReset = () => {
    localStorage.removeItem('tracked_delivery_session_id');
    window.location.reload();
  };

  private handleFullReset = () => {
    localStorage.clear();
    window.location.reload();
  };

  public override render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen w-full bg-[#0B1523] text-white flex items-center justify-center p-6">
          <div className="bg-[#142338] border border-slate-700/80 rounded-3xl p-8 max-w-lg w-full text-center shadow-2xl space-y-6">
            <div className="w-16 h-16 bg-rose-500/20 text-rose-400 rounded-2xl flex items-center justify-center mx-auto border border-rose-500/30">
              <AlertTriangle size={32} />
            </div>

            <div className="space-y-2">
              <h2 className="text-2xl font-black text-white">Se detectó una interrupción</h2>
              <p className="text-xs text-slate-300 leading-relaxed">
                El sistema protegió la sesión activa. Puedes recargar para restaurar la vista inmediatamente.
              </p>
            </div>

            {this.state.error && (
              <div className="bg-black/40 border border-slate-800 rounded-2xl p-4 text-left font-mono text-[11px] text-rose-300 max-h-36 overflow-y-auto">
                <span className="font-bold text-slate-400 block mb-1">Detalle del error:</span>
                {this.state.error.message || String(this.state.error)}
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              <button
                type="button"
                onClick={this.handleReset}
                className="flex-1 py-3.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <RefreshCw size={15} />
                <span>Recargar Sistema</span>
              </button>

              <button
                type="button"
                onClick={this.handleFullReset}
                className="py-3.5 px-4 bg-white/10 hover:bg-white/20 text-slate-300 rounded-xl font-bold text-xs transition-colors cursor-pointer"
              >
                Restaurar Todo
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
