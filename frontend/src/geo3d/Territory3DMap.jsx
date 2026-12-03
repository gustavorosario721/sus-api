import { Component, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Maximize2, Minimize2, Minus, Plus, RotateCcw } from 'lucide-react';
import { getGeoStateMunicipalities } from '../api';
import { buildScene } from './projection.js';
import { drawScene, hitTest } from './renderer.js';
import {
  STATUS, STATUS_LABEL, buildScale, classIndex, formatIndicator, heightFor, legendRanges, statusOf, styleFor
} from './colorScale.js';
import {
  municipalityCodeFromFeature, stateCodeFromFeature, ufByCode, ufFromMunicipalityCode
} from './territories.js';

const ZOOM_MIN = 0.6;
const ZOOM_MAX = 5;
const TILT_MIN = 12;
const TILT_MAX = 82;
const DEFAULT_CAMERA = { yaw: 0, tilt: 55, zoom: 1, panX: 0, panY: 0 };

const PALETTES = {
  light: { bgInner: '#f4fbfe', bgOuter: '#cfe6f1', label: '#12304a', stroke: 'rgba(255,255,255,.95)', hover: '#0c3a63', select: '#0b7fa0', glow: 'rgba(40,200,230,.9)', rim: '#ffffff', glowA: 'rgba(120,225,240,.35)', glowB: 'rgba(120,190,255,.28)' },
  dark: { bgInner: '#12395a', bgOuter: '#08233b', label: '#e7f3fa', stroke: 'rgba(190,235,248,.34)', hover: '#ffffff', select: '#7ee6f2', glow: 'rgba(90,230,250,.95)', rim: '#bfefff', glowA: 'rgba(70,200,235,.22)', glowB: 'rgba(80,140,255,.18)' }
};

const prefersReducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function territoryName(item, level) {
  if (level === 'national') return ufByCode(item.code)?.nome || item.feature?.properties?.nome || `UF ${item.code}`;
  return item.feature?.properties?.nome || `Município de código ${item.code}`;
}

function territorySigla(code, level) {
  return level === 'national' ? ufByCode(code)?.sigla : ufByCode(ufFromMunicipalityCode(code))?.sigla;
}

function valueText(item, indicator, unitLabel) {
  if (item.status !== STATUS.WITH_RECORDS) return STATUS_LABEL[item.status];
  if (indicator === 'share') return `${formatIndicator(item.value, 'share')} do total mapeado nesta consulta`;
  return `${formatIndicator(item.raw, 'count')} ${unitLabel}`;
}

function formatDateTime(value) {
  if (!value) return 'Não informada';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString('pt-BR');
}

function Territory3DInner({ statesGeojson, data, hasQuery, unitLabel = 'registros na página', context = {}, onRenderFailure, variant = 'full' }) {
  const isDark = typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark';
  const palette = isDark ? PALETTES.dark : PALETTES.light;
  const [indicator, setIndicator] = useState('count');
  const [level, setLevel] = useState('national');
  const [ufCode, setUfCode] = useState(null);
  const [municipalCache, setMunicipalCache] = useState({});
  const [municipalState, setMunicipalState] = useState({ loading: false, error: '' });
  const [camera, setCamera] = useState(DEFAULT_CAMERA);
  const [selectedCode, setSelectedCode] = useState(null);
  const [hover, setHover] = useState(null);
  const [size, setSize] = useState({ width: 640, height: 440 });
  const [fullscreen, setFullscreen] = useState(false);
  const rootRef = useRef(null);
  const cameraRef = useRef(DEFAULT_CAMERA);
  const tweenRef = useRef(0);
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const hitsRef = useRef([]);
  const frameRef = useRef(0);
  const pointersRef = useRef(new Map());
  const gestureRef = useRef(null);
  const ufRef = useRef(null);
  cameraRef.current = camera;

  const activeFeatures = level === 'uf'
    ? municipalCache[ufCode]?.features || null
    : statesGeojson?.features || null;
  const prepared = useMemo(() => {
    if (!activeFeatures) return null;
    const codeOf = level === 'uf' ? municipalityCodeFromFeature : stateCodeFromFeature;
    const scene = buildScene(activeFeatures, { codeOf });
    return { items: scene.items.filter(item => item.code) };
  }, [activeFeatures, level]);

  const totalsMap = level === 'uf' ? data.byMunicipality : data.byUf;
  const itemsWithValues = useMemo(() => (prepared ? prepared.items.map(item => {
    const raw = totalsMap.get(item.code) || 0;
    const value = indicator === 'share' ? (data.totalMapped > 0 ? raw / data.totalMapped : 0) : raw;
    return { ...item, raw, value, status: statusOf({ hasQuery, value: raw }) };
  }) : []), [prepared, totalsMap, data.totalMapped, indicator, hasQuery]);

  const scale = useMemo(() => buildScale(
    itemsWithValues.filter(item => item.status === STATUS.WITH_RECORDS).map(item => item.value)
  ), [itemsWithValues]);

  const geometry = useMemo(() => new Map(itemsWithValues.map(item => {
    const index = item.status === STATUS.WITH_RECORDS ? classIndex(item.value, scale) : 0;
    return [item.code, {
      style: styleFor(item.status, index, isDark),
      height: heightFor(item.status, item.value, scale)
    }];
  })), [itemsWithValues, scale, isDark]);

  const itemByCode = useMemo(() => new Map(itemsWithValues.map(item => [item.code, item])), [itemsWithValues]);
  const selectedItem = selectedCode ? itemByCode.get(selectedCode) || null : null;
  const hoverItem = hover ? itemByCode.get(hover.code) || null : null;
  const hoverCode = hover?.code ?? null;
  const showLabels = level === 'national';
  const { width, height } = size;

  // Ajusta o canvas ao contêiner, respeitando a densidade de pixels.
  useEffect(() => {
    const element = containerRef.current;
    if (!element || typeof ResizeObserver === 'undefined') return undefined;
    const update = () => {
      const nextWidth = Math.max(280, Math.floor(element.clientWidth));
      const inFullscreen = Boolean(document.fullscreenElement && document.fullscreenElement === rootRef.current);
      const base = variant === 'hero' ? (nextWidth < 680 ? 380 : 500) : nextWidth < 680 ? 380 : 480;
      setSize({ width: nextWidth, height: inFullscreen ? Math.max(360, Math.floor(element.clientHeight)) : base });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [variant, fullscreen]);

  useEffect(() => {
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement && document.fullscreenElement === rootRef.current));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  useEffect(() => () => cancelAnimationFrame(tweenRef.current), []);

  // Transição de câmera: interpolação suave, ativa somente durante o movimento e
  // desligada quando o sistema pede redução de animações.
  const tweenCamera = (patch, duration = 650) => {
    cancelAnimationFrame(tweenRef.current);
    const from = cameraRef.current;
    const to = { ...from, ...patch };
    if (duration <= 0 || prefersReducedMotion()) { setCamera(to); return; }
    const startedAt = performance.now();
    const step = now => {
      const t = Math.min(1, (now - startedAt) / duration);
      const e = 1 - Math.pow(1 - t, 3);
      setCamera({
        yaw: from.yaw + (to.yaw - from.yaw) * e,
        tilt: from.tilt + (to.tilt - from.tilt) * e,
        zoom: from.zoom + (to.zoom - from.zoom) * e,
        panX: from.panX + (to.panX - from.panX) * e,
        panY: from.panY + (to.panY - from.panY) * e
      });
      if (t < 1) tweenRef.current = requestAnimationFrame(step);
    };
    tweenRef.current = requestAnimationFrame(step);
  };
  const zoomBy = factor => tweenCamera({ zoom: clamp(cameraRef.current.zoom * factor, ZOOM_MIN, ZOOM_MAX) }, 220);
  const resetCamera = () => tweenCamera(DEFAULT_CAMERA, 600);
  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else rootRef.current?.requestFullscreen?.();
  };

  // Desenho sob demanda: agrupa mudanças em um único quadro.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !prepared) return undefined;
    cancelAnimationFrame(frameRef.current);
    frameRef.current = requestAnimationFrame(() => {
      try {
        const ctx = canvas.getContext('2d');
        if (!ctx) { onRenderFailure?.(new Error('Canvas 2D indisponível neste navegador.')); return; }
        const dpr = window.devicePixelRatio || 1;
        const pixelWidth = Math.round(width * dpr);
        const pixelHeight = Math.round(height * dpr);
        if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
        if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
        hitsRef.current = drawScene(ctx, {
          width, height, dpr, prepared, camera, geometry, palette, hoverCode, selectedCode, showLabels
        });
      } catch (error) {
        onRenderFailure?.(error);
      }
    });
    return () => cancelAnimationFrame(frameRef.current);
  }, [prepared, camera, geometry, palette, hoverCode, selectedCode, showLabels, width, height, onRenderFailure]);

  // Zoom com roda do mouse; listener não passivo para impedir a rolagem da página.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const onWheel = event => {
      event.preventDefault();
      setCamera(current => ({ ...current, zoom: clamp(current.zoom * Math.exp(-event.deltaY * 0.0012), ZOOM_MIN, ZOOM_MAX) }));
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, []);

  const localPoint = event => {
    const rect = canvasRef.current.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const openUf = async uf => {
    if (!uf) return;
    ufRef.current = uf;
    setLevel('uf');
    setUfCode(uf);
    setSelectedCode(null);
    setHover(null);
    // Aproximação animada: parte de uma vista mais próxima e assenta na vista padrão do estado.
    cancelAnimationFrame(tweenRef.current);
    setCamera(current => ({ ...current, zoom: 0.55, panX: 0, panY: 0, yaw: 0 }));
    requestAnimationFrame(() => tweenCamera({ zoom: 1, panX: 0, panY: 0, yaw: 0, tilt: 52 }, 750));
    if (municipalCache[uf]) {
      // Ao reutilizar o cache, encerra qualquer estado de carregamento/erro
      // deixado por uma navegação anterior.
      setMunicipalState({ loading: false, error: '' });
      return;
    }
    setMunicipalState({ loading: true, error: '' });
    try {
      const geo = await getGeoStateMunicipalities(uf);
      setMunicipalCache(previous => ({ ...previous, [uf]: geo }));
      if (ufRef.current === uf) setMunicipalState({ loading: false, error: '' });
    } catch (error) {
      if (ufRef.current === uf) setMunicipalState({ loading: false, error: error.message || 'Não foi possível carregar as malhas municipais.' });
    }
  };

  const backToNational = () => {
    ufRef.current = null;
    setLevel('national');
    setUfCode(null);
    setSelectedCode(null);
    setHover(null);
    setMunicipalState({ loading: false, error: '' });
    tweenCamera({ zoom: 1, panX: 0, panY: 0, yaw: 0, tilt: DEFAULT_CAMERA.tilt }, 600);
  };

  const onPointerDown = event => {
    cancelAnimationFrame(tweenRef.current);
    const point = localPoint(event);
    pointersRef.current.set(event.pointerId, point);
    canvasRef.current.setPointerCapture?.(event.pointerId);
    if (pointersRef.current.size === 1) {
      gestureRef.current = {
        type: 'drag', startX: point.x, startY: point.y, lastX: point.x, lastY: point.y,
        moved: false, pan: event.shiftKey || event.button === 2
      };
    } else if (pointersRef.current.size === 2) {
      const [first, second] = [...pointersRef.current.values()];
      gestureRef.current = { type: 'pinch', startDistance: distance(first, second), startZoom: camera.zoom };
    }
  };

  const onPointerMove = event => {
    const point = localPoint(event);
    if (pointersRef.current.has(event.pointerId)) pointersRef.current.set(event.pointerId, point);
    const gesture = gestureRef.current;

    if (gesture?.type === 'pinch' && pointersRef.current.size >= 2) {
      const [first, second] = [...pointersRef.current.values()];
      const ratio = distance(first, second) / (gesture.startDistance || 1);
      setCamera(current => ({ ...current, zoom: clamp(gesture.startZoom * ratio, ZOOM_MIN, ZOOM_MAX) }));
      return;
    }
    if (gesture?.type === 'drag' && pointersRef.current.has(event.pointerId)) {
      const dx = point.x - gesture.lastX;
      const dy = point.y - gesture.lastY;
      gesture.lastX = point.x;
      gesture.lastY = point.y;
      if (Math.abs(point.x - gesture.startX) + Math.abs(point.y - gesture.startY) > 4) gesture.moved = true;
      if (gesture.moved) {
        setHover(null);
        if (gesture.pan) {
          setCamera(current => ({ ...current, panX: current.panX + dx, panY: current.panY + dy }));
        } else {
          setCamera(current => ({
            ...current,
            yaw: current.yaw + dx * 0.35,
            tilt: clamp(current.tilt - dy * 0.25, TILT_MIN, TILT_MAX)
          }));
        }
      }
      return;
    }
    const hit = hitTest(hitsRef.current, point.x, point.y);
    setHover(hit ? { code: hit.code, x: point.x, y: point.y } : null);
  };

  const finishPointer = (event, select) => {
    const point = localPoint(event);
    const gesture = gestureRef.current;
    pointersRef.current.delete(event.pointerId);
    if (select && gesture?.type === 'drag' && !gesture.moved && pointersRef.current.size === 0) {
      const hit = hitTest(hitsRef.current, point.x, point.y);
      setSelectedCode(hit ? hit.code : null);
    }
    if (pointersRef.current.size === 0) gestureRef.current = null;
    else if (gesture?.type === 'pinch') gestureRef.current = null;
  };

  const onDoubleClick = event => {
    if (level !== 'national') return;
    const point = localPoint(event);
    const hit = hitTest(hitsRef.current, point.x, point.y);
    if (hit) openUf(hit.code);
  };

  const onKeyDown = event => {
    const actions = {
      ArrowLeft: () => setCamera(current => ({ ...current, yaw: current.yaw - 6 })),
      ArrowRight: () => setCamera(current => ({ ...current, yaw: current.yaw + 6 })),
      ArrowUp: () => setCamera(current => ({ ...current, tilt: clamp(current.tilt + 4, TILT_MIN, TILT_MAX) })),
      ArrowDown: () => setCamera(current => ({ ...current, tilt: clamp(current.tilt - 4, TILT_MIN, TILT_MAX) })),
      '+': () => zoomBy(1.2),
      '=': () => zoomBy(1.2),
      '-': () => zoomBy(1 / 1.2),
      '0': resetCamera,
      f: toggleFullscreen,
      Escape: () => { if (level === 'uf') backToNational(); },
      Enter: () => { if (level === 'national' && selectedCode) openUf(selectedCode); }
    };
    const action = actions[event.key];
    if (action) {
      event.preventDefault();
      action();
    }
  };

  const loadingStates = !statesGeojson && level === 'national';
  const ufName = level === 'uf' ? ufByCode(ufCode)?.nome || `UF ${ufCode}` : null;
  const legend = legendRanges(scale, indicator);
  const yearsText = data.years?.length ? data.years.join(', ') : 'Não informado pela fonte';
  const filtersText = context.filters?.length ? context.filters.join(' · ') : 'Nenhum filtro além da fonte';
  const liveText = selectedItem
    ? `${territoryName(selectedItem, level)}: ${valueText(selectedItem, indicator, unitLabel)}`
    : '';
  const tableRows = [...itemsWithValues].sort((a, b) => b.raw - a.raw || String(a.code).localeCompare(String(b.code)));

  return (
    <div className={`territory3d territory3d--${variant}${fullscreen ? ' is-fullscreen' : ''}`} ref={rootRef}>
      <div className="territory3d-toolbar">
        <div className="territory3d-breadcrumb" aria-label="Nível geográfico">
          <button type="button" className="territory3d-crumb" onClick={backToNational} disabled={level === 'national'}>Brasil</button>
          {level === 'national' && selectedItem && <><span aria-hidden="true">›</span><b>{territoryName(selectedItem, 'national')}</b></>}
          {level === 'uf' && <><span aria-hidden="true">›</span><button type="button" className="territory3d-crumb" onClick={() => { setSelectedCode(null); tweenCamera({ zoom: 1, panX: 0, panY: 0 }, 450); }} disabled={!selectedItem}>{ufName}</button></>}
          {level === 'uf' && selectedItem && <><span aria-hidden="true">›</span><b>{territoryName(selectedItem, 'uf')}</b></>}
        </div>
        <div className="territory3d-controls">
          <label className="territory3d-select">
            <span>Indicador</span>
            <select value={indicator} onChange={event => setIndicator(event.target.value)}>
              <option value="count">Contagem de registros</option>
              <option value="share">Participação na consulta (%)</option>
            </select>
          </label>
          <button type="button" className="territory3d-iconbtn" aria-label="Aproximar" onClick={() => zoomBy(1.2)}><Plus size={16} /></button>
          <button type="button" className="territory3d-iconbtn" aria-label="Afastar" onClick={() => zoomBy(1 / 1.2)}><Minus size={16} /></button>
          <button type="button" className="territory3d-textbtn" onClick={resetCamera}><RotateCcw size={14} /> Redefinir vista</button>
          <button type="button" className="territory3d-iconbtn" aria-label={fullscreen ? 'Sair da tela cheia' : 'Expandir em tela cheia'} aria-pressed={fullscreen} onClick={toggleFullscreen}>{fullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}</button>
          {level === 'national' && selectedItem && (
            <button type="button" className="territory3d-textbtn" onClick={() => openUf(selectedItem.code)}>
              Ver municípios de {territorySigla(selectedItem.code, 'national')}
            </button>
          )}
        </div>
      </div>

      <div className="territory3d-body">
        <div className="territory3d-stage" ref={containerRef}>
          <canvas
            ref={canvasRef}
            className="territory3d-canvas"
            style={{ width, height }}
            tabIndex={0}
            role="application"
            aria-label={`Mapa 3D ${level === 'national' ? 'do Brasil por Unidade da Federação' : `de ${ufName} por município`}. Use as setas para girar, + e − para zoom, Enter para abrir a UF selecionada e Escape para voltar ao Brasil.`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={event => finishPointer(event, true)}
            onPointerCancel={event => finishPointer(event, false)}
            onPointerLeave={() => { if (!gestureRef.current) setHover(null); }}
            onDoubleClick={onDoubleClick}
            onKeyDown={onKeyDown}
            onContextMenu={event => event.preventDefault()}
          />
          {hoverItem && hover && (
            <div className="territory3d-tooltip" style={{ left: Math.min(hover.x + 14, width - 230), top: Math.max(8, hover.y - 10) }}>
              <b>{territoryName(hoverItem, level)}</b>
              <span>{valueText(hoverItem, indicator, unitLabel)}</span>
            </div>
          )}
          {loadingStates && <div className="territory3d-overlay">Carregando limites das Unidades da Federação (IBGE)…</div>}
          {level === 'uf' && municipalState.loading && <div className="territory3d-overlay">Carregando malhas municipais de {ufName} (IBGE)…</div>}
          {level === 'uf' && municipalState.error && (
            <div className="territory3d-overlay territory3d-overlay-error" role="alert">
              <AlertCircle size={18} />
              <span>{municipalState.error}</span>
              <button type="button" className="territory3d-textbtn" onClick={() => openUf(ufCode)}>Tentar novamente</button>
              <button type="button" className="territory3d-textbtn" onClick={backToNational}>Voltar ao Brasil</button>
            </div>
          )}
          <p className="visually-hidden" aria-live="polite">{liveText}</p>
          <div className="territory3d-hint">Arraste para girar · Shift + arraste ou botão direito para mover · Roda ou pinça para zoom · Duplo clique abre os municípios</div>
        </div>

        <aside className="territory3d-side">
          <section className="territory3d-legend" aria-label="Legenda">
            <h3>Legenda · {indicator === 'share' ? 'participação na consulta' : unitLabel}</h3>
            {scale.max > 0 ? legend.map((entry, index) => (
              <div className="territory3d-legend-row" key={`range-${index}`}>
                <i style={{ background: entry.color }} />
                <span>{entry.label}</span>
                <small>{entry.count} {entry.count === 1 ? 'território' : 'territórios'}</small>
              </div>
            )) : <p className="territory3d-legend-note">Nenhum território com registros nesta consulta.</p>}
            <div className="territory3d-legend-row"><i style={{ background: geometryNeutral(isDark, STATUS.NO_RECORDS) }} /><span>Sem registro exibido nesta consulta</span></div>
            <p className="territory3d-legend-note">Sem registro não significa zero: a fonte pode não ter enviado a linha, ou o grupo pode ter sido ocultado por privacidade.</p>
            <div className="territory3d-legend-row"><i style={{ background: geometryNeutral(isDark, STATUS.NOT_QUERIED) }} /><span>{hasQuery ? 'Malha sem correspondência' : 'Ainda não consultado'}</span></div>
          </section>

          {tableRows.some(item => item.status === STATUS.WITH_RECORDS) && (
            <section className="territory3d-rank" aria-label="Territórios com mais registros nesta consulta">
              <h3>Maiores contagens · {level === 'uf' ? 'municípios' : 'UFs'}</h3>
              <ol>
                {tableRows.filter(item => item.status === STATUS.WITH_RECORDS).slice(0, 5).map(item => (
                  <li key={item.code}>
                    <button type="button" onClick={() => setSelectedCode(item.code)} aria-pressed={item.code === selectedCode}>
                      <span>{territoryName(item, level)}</span>
                      <b>{formatIndicator(item.raw, 'count')}</b>
                    </button>
                  </li>
                ))}
              </ol>
            </section>
          )}

          <section className="territory3d-detail" aria-live="polite">
            {selectedItem ? (
              <>
                <h3>{territoryName(selectedItem, level)}</h3>
                <dl>
                  <dt>Código IBGE</dt><dd>{selectedItem.code}</dd>
                  <dt>UF</dt><dd>{territorySigla(selectedItem.code, level) || '—'}</dd>
                  <dt>Situação</dt><dd>{valueText(selectedItem, indicator, unitLabel)}</dd>
                  <dt>Indicador</dt><dd>{indicator === 'share' ? 'Participação do território no total mapeado da consulta' : `Contagem de ${unitLabel}`}</dd>
                  <dt>Incidência e mortalidade</dt><dd>Não calculadas: não há população de referência integrada à consulta.</dd>
                  <dt>Período analisado</dt><dd>{yearsText}</dd>
                  <dt>Filtros ativos</dt><dd>{filtersText}</dd>
                  <dt>Fonte</dt><dd>{context.sourceLabel || 'Não informada'}{context.endpoint ? ` · ${context.endpoint}` : ''}</dd>
                  <dt>Consultado em</dt><dd>{formatDateTime(context.fetchedAt)}</dd>
                </dl>
                {context.privacyNote && <p className="territory3d-legend-note">{context.privacyNote}</p>}
              </>
            ) : (
              <p className="territory3d-legend-note">Selecione um território no mapa para ver seus dados, período, filtros e fonte.</p>
            )}
            {data.unmappedRecords > 0 && (
              <p className="territory3d-legend-note">{formatIndicator(data.unmappedRecords, 'count')} registros da página não puderam ser associados a uma UF e ficam fora do mapa.</p>
            )}
          </section>
        </aside>
      </div>

      <details className="territory3d-table">
        <summary>Tabela de territórios ({tableRows.length}) · alternativa textual ao mapa</summary>
        <div className="data-table-wrap">
          <table className="data-table">
            <thead><tr><th>Território</th><th>Código IBGE</th><th>Situação nesta consulta</th></tr></thead>
            <tbody>
              {tableRows.map(item => (
                <tr key={item.code} onClick={() => setSelectedCode(item.code)} className={item.code === selectedCode ? 'row-selected' : undefined}>
                  <td>{territoryName(item, level)}</td>
                  <td>{item.code}</td>
                  <td>{valueText(item, indicator, unitLabel)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

function geometryNeutral(isDark, status) {
  return styleFor(status, 0, isDark).top;
}

class Territory3DBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    this.props.onRenderFailure?.(error);
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="methodology-warning" role="alert">
          <AlertCircle size={16} />
          <span>Não foi possível renderizar o mapa 3D neste navegador. A visão 2D continua disponível.</span>
        </div>
      );
    }
    return this.props.children;
  }
}

/**
 * Mapa territorial 3D. Usa apenas dados já recebidos pela consulta epidemiológica,
 * com malhas oficiais do IBGE. Qualquer falha de renderização é isolada e
 * devolvida ao pai, que alterna para a visão 2D.
 */
export default function Territory3DMap(props) {
  return (
    <Territory3DBoundary onRenderFailure={props.onRenderFailure}>
      <Territory3DInner {...props} />
    </Territory3DBoundary>
  );
}
