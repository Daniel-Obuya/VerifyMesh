import React from 'react';
import { AlertTriangle, RotateCcw, Home } from 'lucide-react';

/**
 * Top-level React Error Boundary so unexpected render errors fail gracefully
 * with a clean dark VerifyMesh recovery UI instead of a blank white screen.
 */
export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      componentStack: '',
      showDetails: false,
    };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error, errorInfo) {
    console.error('VerifyMesh UI ErrorBoundary caught an error:', error, errorInfo);
    this.setState({
      componentStack: errorInfo?.componentStack || error?.stack || '',
    });
  }

  handleReload = () => {
    window.location.reload();
  };

  handleGoHome = () => {
    window.location.href = '/';
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#060913] text-slate-100 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl bg-[#0b1020] border border-[#1b2542] shadow-2xl p-6 sm:p-8 space-y-5">
            <div className="flex items-start gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-rose-950/70 border border-rose-500/40 text-rose-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-rose-400">
                  VerifyMesh Recovery Shield
                </span>
                <h1 className="text-lg font-bold font-sora text-white mt-0.5">
                  Something interrupted this view
                </h1>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                  A component failed while rendering this page. Your account session and database records remain safe. Reload the page or return to your dashboard to continue.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={this.handleReload}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#2942d9] to-[#5a6ef0] hover:brightness-110 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer transition-all"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reload Page</span>
              </button>
              <button
                type="button"
                onClick={this.handleGoHome}
                className="px-4 py-2 rounded-xl bg-[#12192e] hover:bg-[#192340] text-slate-200 border border-[#2b3a67] text-xs font-semibold flex items-center gap-2 cursor-pointer transition-all"
              >
                <Home className="w-3.5 h-3.5 text-indigo-400" />
                <span>Return to Dashboard</span>
              </button>
              <button
                type="button"
                onClick={() => this.setState((prev) => ({ showDetails: !prev.showDetails }))}
                className="ml-auto text-[11px] font-medium text-slate-400 hover:text-indigo-300 cursor-pointer"
              >
                {this.state.showDetails ? 'Hide technical details' : 'Show technical details'}
              </button>
            </div>

            {this.state.showDetails && (
              <div className="p-3.5 rounded-xl bg-[#070b14] border border-[#1b2542] text-[11px] font-mono text-rose-300 overflow-x-auto max-h-48 overflow-y-auto space-y-1.5">
                <div className="font-bold text-rose-200">{this.state.errorMessage}</div>
                {this.state.componentStack && (
                  <pre className="text-[10px] text-slate-400 whitespace-pre-wrap">{this.state.componentStack}</pre>
                )}
              </div>
            )}
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
