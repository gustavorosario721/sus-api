import { Component } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';

export default class RenderErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, info) {
    console.error('Erro de renderização na aplicação acolheSUS:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <section className="app-render-error" role="alert" aria-live="assertive">
          <AlertCircle size={28} />
          <div>
            <h2>Não foi possível exibir esta tela</h2>
            <p>Ocorreu uma falha ao montar a interface. Seus filtros e dados não serão apresentados como se a consulta tivesse sido concluída.</p>
            <button type="button" className="btn-primary-custom" onClick={() => window.location.reload()}>
              <RefreshCw size={14} /> Recarregar aplicação
            </button>
          </div>
        </section>
      );
    }
    return this.props.children;
  }
}
