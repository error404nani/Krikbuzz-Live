import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error?.message || 'Unexpected rendering error.' };
  }

  componentDidCatch(error: Error) {
    console.error('[Krikbuzz UI ErrorBoundary]', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-obsidian text-slate-100">
          <div className="glass-card rounded-2xl p-6 max-w-sm text-center space-y-3">
            <AlertTriangle className="w-8 h-8 text-crimson-wicket mx-auto" />
            <h1 className="text-base font-bold text-white">Display Recovered from an Error</h1>
            <p className="text-xs text-slate-400">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-lime-electric text-obsidian font-bold text-xs hover:bg-lime-300"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Reload Match Centre
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
