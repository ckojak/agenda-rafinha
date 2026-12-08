// Error boundary — evita que um erro de render desmonte a página inteira
// (tela em branco). Sem ele, qualquer exceção no render (ex.: o TDZ do
// isPaid em 07/12/2026) derrubava o painel todo. Com ele, mostra uma tela
// de erro com botão de recarregar, e o resto do app continua.
import { Component, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: unknown): State {
    return { hasError: true, message: error instanceof Error ? error.message : 'Erro desconhecido' };
  }

  componentDidCatch(error: unknown): void {
    console.error('[ErrorBoundary]', error);
  }

  render(): ReactNode {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="min-h-screen bg-cream flex items-center justify-center px-4">
        <div className="bg-white rounded-2xl border border-stone-200 p-6 max-w-md w-full text-center">
          <h1 className="font-display text-xl font-semibold text-ink">Algo deu errado</h1>
          <p className="text-sm text-stone-600 mt-2">
            A página encontrou um erro e não pôde continuar. Recarregue para tentar de novo.
          </p>
          {this.state.message && (
            <p className="text-xs text-stone-500 mt-3 break-all">{this.state.message}</p>
          )}
          <button
            onClick={() => window.location.reload()}
            className="mt-5 bg-brand-700 text-cream font-semibold rounded-full px-6 py-3"
          >
            Recarregar a página
          </button>
        </div>
      </div>
    );
  }
}
