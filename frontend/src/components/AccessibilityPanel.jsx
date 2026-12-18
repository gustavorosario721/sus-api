import { useEffect, useRef, useState } from 'react';
import { Accessibility, Check, RotateCcw, X } from 'lucide-react';

const STORAGE_KEY = 'acolhesus-accessibility-preferences';
const DEFAULT_PREFERENCES = Object.freeze({
  fontScale: '1',
  colorVision: 'standard',
  highContrast: false,
  simplifiedReading: false,
  largeTargets: false,
  reducedMotion: false
});

function readPreferences() {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_PREFERENCES };
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    const saved = parsed && typeof parsed === 'object' ? parsed : {};
    return {
      ...DEFAULT_PREFERENCES,
      ...saved,
      fontScale: ['1', '1.1', '1.2', '1.35'].includes(String(saved.fontScale))
        ? String(saved.fontScale)
        : DEFAULT_PREFERENCES.fontScale,
      colorVision: ['standard', 'deuteranomaly', 'deuteranopia', 'protanomaly', 'protanopia', 'tritanomaly', 'tritanopia', 'achromatopsia', 'monochromacy'].includes(String(saved.colorVision))
        ? String(saved.colorVision)
        : DEFAULT_PREFERENCES.colorVision,
      highContrast: saved.highContrast === true,
      simplifiedReading: saved.simplifiedReading === true,
      largeTargets: saved.largeTargets === true,
      reducedMotion: saved.reducedMotion === true
    };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

const SWITCHES = [
  { key: 'highContrast', title: 'Alto contraste', description: 'Reforça textos, contornos e separação entre superfícies.' },
  { key: 'simplifiedReading', title: 'Leitura simplificada', description: 'Aumenta o espaçamento e reduz elementos decorativos.' },
  { key: 'largeTargets', title: 'Controles ampliados', description: 'Aumenta a área de botões e controles para facilitar o toque.' },
  { key: 'reducedMotion', title: 'Reduzir movimentos', description: 'Desativa animações decorativas e movimentos automáticos do mapa.' }
];

export default function AccessibilityPanel() {
  const [open, setOpen] = useState(false);
  const [preferences, setPreferences] = useState(readPreferences);
  const [announcement, setAnnouncement] = useState('');
  const triggerRef = useRef(null);
  const closeRef = useRef(null);

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--a11y-font-scale', preferences.fontScale);
    root.dataset.a11yColorVision = preferences.colorVision;
    root.dataset.a11yContrast = String(preferences.highContrast);
    root.dataset.a11ySimple = String(preferences.simplifiedReading);
    root.dataset.a11yLargeTargets = String(preferences.largeTargets);
    root.dataset.reduceMotion = String(preferences.reducedMotion);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
    } catch {
      // As preferências continuam ativas durante esta sessão, mesmo sem armazenamento local.
    }
  }, [preferences]);

  useEffect(() => {
    if (!open) return undefined;
    closeRef.current?.focus();
    const onKeyDown = event => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const update = (key, value, description) => {
    setPreferences(current => ({ ...current, [key]: value }));
    setAnnouncement(description);
  };

  const reset = () => {
    setPreferences({ ...DEFAULT_PREFERENCES });
    setAnnouncement('Preferências de acessibilidade restauradas.');
  };

  return (
    <div className="accessibility-control">
      <button
        ref={triggerRef}
        className="icon-button accessibility-trigger"
        type="button"
        aria-label="Abrir configurações de acessibilidade"
        aria-expanded={open}
        aria-controls="accessibility-panel"
        onClick={() => setOpen(value => !value)}
      >
        <Accessibility size={18} />
      </button>
      {open && (
        <section className="accessibility-panel" id="accessibility-panel" role="region" aria-labelledby="accessibility-title">
          <header className="accessibility-panel-header">
            <div>
              <span className="accessibility-panel-eyebrow">PREFERÊNCIAS DA PLATAFORMA</span>
              <h2 id="accessibility-title">Acessibilidade</h2>
            </div>
            <button ref={closeRef} type="button" className="accessibility-close" aria-label="Fechar configurações de acessibilidade" onClick={() => { setOpen(false); triggerRef.current?.focus(); }}>
              <X size={18} />
            </button>
          </header>

          <div className="accessibility-font-control">
            <label htmlFor="accessibility-font-scale">Tamanho do texto</label>
            <select id="accessibility-font-scale" value={preferences.fontScale} onChange={event => update('fontScale', event.target.value, 'Tamanho do texto atualizado.')}>
              <option value="1">Padrão</option>
              <option value="1.1">Um pouco maior</option>
              <option value="1.2">Maior</option>
              <option value="1.35">Bem maior</option>
            </select>
            <small>O zoom do navegador continua disponível para ampliação de até 200% ou 400%.</small>
          </div>

          <div className="accessibility-font-control">
            <label htmlFor="accessibility-color-vision">Perfil de percepção de cores</label>
            <select id="accessibility-color-vision" value={preferences.colorVision} onChange={event => update('colorVision', event.target.value, 'Perfil de cores atualizado.') }>
              <option value="standard">Padrão</option>
              <option value="deuteranomaly">Vermelho-verde · deuteranomalia</option>
              <option value="deuteranopia">Vermelho-verde · deuteranopia</option>
              <option value="protanomaly">Vermelho-verde · protanomalia</option>
              <option value="protanopia">Vermelho-verde · protanopia</option>
              <option value="tritanomaly">Azul-amarelo · tritanomalia</option>
              <option value="tritanopia">Azul-amarelo · tritanopia</option>
              <option value="achromatopsia">Percepção acromática · acromatopsia</option>
              <option value="monochromacy">Percepção acromática · monocromacia</option>
            </select>
            <small>Recurso de apresentação visual; não é uma simulação clínica. Legendas e valores textuais continuam disponíveis.</small>
          </div>

          <div className="accessibility-switches">
            {SWITCHES.map(item => (
              <div className="accessibility-switch-row" key={item.key}>
                <div>
                  <strong>{item.title}</strong>
                  <small>{item.description}</small>
                </div>
                <button
                  type="button"
                  className={`accessibility-switch ${preferences[item.key] ? 'is-on' : ''}`}
                  role="switch"
                  aria-checked={preferences[item.key]}
                  aria-label={item.title}
                  onClick={() => update(item.key, !preferences[item.key], `${item.title} ${preferences[item.key] ? 'desativado' : 'ativado'}.`)}
                >
                  <span aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>

          <div className="accessibility-panel-footer">
            <button type="button" className="accessibility-reset" onClick={reset}><RotateCcw size={14} /> Restaurar padrão</button>
            <button type="button" className="accessibility-done" onClick={() => { setOpen(false); triggerRef.current?.focus(); }}><Check size={15} /> Concluir</button>
          </div>
          <p className="accessibility-guidance">Dica: o navegador também oferece zoom, navegação por teclado e integração com leitores de tela. O mapa inclui controles e informações textuais complementares.</p>
          <span className="visually-hidden" role="status" aria-live="polite">{announcement}</span>
        </section>
      )}
    </div>
  );
}
