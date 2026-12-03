import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Layers3, Minus, Plus, RotateCcw, X } from 'lucide-react';
import { getGeoStates } from '../api';
import { buildScene, makeView, projectPoint, scenePoint } from './projection.js';
import { drawScene } from './renderer.js';
import { stateCodeFromFeature } from './territories.js';
import { FACILITY_CLASSES, clusterScreenPoints, facilityClass, nearestHit } from './facility3d.js';

const ZOOM_MIN = 0.7;
const ZOOM_MAX = 16;
const DEFAULT_CAMERA = { yaw: 0, tilt: 52, zoom: 1, panX: 0, panY: 0 };
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const PALETTES = {
  light: { bgInner: '#f4fbfe', bgOuter: '#cfe6f1', label: '#12304a', stroke: 'rgba(255,255,255,.95)', hover: '#0c3a63', select: '#0b7fa0', glow: 'rgba(40,200,230,.9)', rim: '#ffffff', glowA: 'rgba(120,225,240,.35)', glowB: 'rgba(120,190,255,.28)' },
  dark: { bgInner: '#12395a', bgOuter: '#08233b', label: '#e7f3fa', stroke: 'rgba(190,235,248,.34)', hover: '#ffffff', select: '#7ee6f2', glow: 'rgba(90,230,250,.95)', rim: '#bfefff', glowA: 'rgba(70,200,235,.22)', glowB: 'rgba(80,140,255,.18)' }
};
const MESH_STYLE = {
  light: { top: '#e3eef5', wall: '#b9cbd8' },
  dark: { top: '#21496a', wall: '#143049' }
};

/**
 * Mapa 3D de estabelecimentos. Os marcadores usam exclusivamente as coordenadas
 * reais recebidas em `points` (já validadas pelo pai); a malha das UFs é a oficial do IBGE.
 */
export default function Facility3DMap({ points, selectedId, onSelectPoint, onRenderFailure }) {
  const [isDark, setIsDark] = useState(() => typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark');
  const [geo, setGeo] = useState(null);
  const [geoError, setGeoError] = useState('');
  const [camera, setCamera] = useState(DEFAULT_CAMERA);
  const [size, setSize] = useState({ width: 640, height: 520 });
  const [hover, setHover] = useState(null);
  const [hiddenClasses, setHiddenClasses] = useState(() => new Set());
  const [clustering, setClustering] = useState(true);
  const [showMesh, setShowMesh] = useState(true);
  const [panelOpen, setPanelOpen] = useState(() => !(typeof window !== 'undefined' && window.matchMedia?.('(max-width: 680px)').matches));
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const hitsRef = useRef([]);
  const frameRef = useRef(0);
  const tweenRef = useRef(0);
  const cameraRef = useRef(DEFAULT_CAMERA);
  const pointersRef = useRef(new Map());
  const gestureRef = useRef(null);
  cameraRef.current = camera;

  // Acompanha a troca de tema feita pelo cabeçalho.
  useEffect(() => {
    const observer = new MutationObserver(() => setIsDark(document.documentElement.dataset.theme === 'dark'));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);

  const loadGeo = useCallback(async () => {
    setGeoError('');
    try {
      const data = await getGeoStates();
      if (data?.type !== 'FeatureCollection' || !Array.isArray(data.features) || !data.features.length) {
        throw new Error('O IBGE retornou uma coleção territorial incompleta.');
      }
      setGeo(data);
    } catch (error) {
      setGeoError(error.message || 'Não foi possível carregar as malhas das Unidades da Federação.');
      onRenderFailure?.(error);
    }
  }, [onRenderFailure]);
  useEffect(() => { loadGeo(); }, [loadGeo]);

  const scene = useMemo(() => (geo ? buildScene(geo.features, { codeOf: stateCodeFromFeature }) : null), [geo]);
  const prepared = useMemo(() => (scene ? { items: showMesh ? scene.items.filter(item => item.code) : [] } : null), [scene, showMesh]);
  const geometry = useMemo(() => new Map((scene?.items || []).map(item => [item.code, { style: isDark ? MESH_STYLE.dark : MESH_STYLE.light, height: 0.006 }])), [scene, isDark]);
  const palette = isDark ? PALETTES.dark : PALETTES.light;

  // Coordenadas reais projetadas para o espaço da cena.
  const placed = useMemo(() => (scene ? points.map(point => {
    const [x, y] = scenePoint(scene, point.lng, point.lat);
    return { point, x, y, cls: facilityClass(point.category) };
  }) : []), [scene, points]);

  const classCounts = useMemo(() => {
    const counts = {};
    for (const entry of placed) counts[entry.cls] = (counts[entry.cls] || 0) + 1;
    return counts;
  }, [placed]);
  const visible = useMemo(() => placed.filter(entry => !hiddenClasses.has(entry.cls)), [placed, hiddenClasses]);
  const selected = useMemo(() => placed.find(entry => String(entry.point.id) === String(selectedId)) || null, [placed, selectedId]);
  const { width, height } = size;

  useEffect(() => {
    const element = containerRef.current;
    if (!element || typeof ResizeObserver === 'undefined') return undefined;
    const update = () => setSize({ width: Math.max(280, Math.floor(element.clientWidth)), height: Math.max(320, Math.floor(element.clientHeight)) });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => () => { cancelAnimationFrame(tweenRef.current); cancelAnimationFrame(frameRef.current); }, []);

  const tweenCamera = useCallback((patch, duration = 600) => {
    cancelAnimationFrame(tweenRef.current);
    const from = cameraRef.current;
    const to = { ...from, ...patch };
    if (duration <= 0 || reducedMotion()) { setCamera(to); return; }
    const startedAt = performance.now();
    const step = now => {
      const t = Math.min(1, (now - startedAt) / duration);
      const e = 1 - Math.pow(1 - t, 3);
      setCamera({
        yaw: from.yaw + (to.yaw - from.yaw) * e, tilt: from.tilt + (to.tilt - from.tilt) * e,
        zoom: from.zoom + (to.zoom - from.zoom) * e, panX: from.panX + (to.panX - from.panX) * e, panY: from.panY + (to.panY - from.panY) * e
      });
      if (t < 1) tweenRef.current = requestAnimationFrame(step);
    };
    tweenRef.current = requestAnimationFrame(step);
  }, []);

  // Centraliza um ponto do plano da cena, aproximando a câmera.
  const focusOn = useCallback((x, y, zoom) => {
    const base = cameraRef.current;
    const nextZoom = clamp(zoom, ZOOM_MIN, ZOOM_MAX);
    const probe = makeView({ width, height, ...base, zoom: nextZoom, panX: 0, panY: 0 });
    const target = projectPoint(probe, x, y, 0);
    tweenCamera({ zoom: nextZoom, panX: width / 2 - target.sx, panY: height / 2 - target.sy }, 700);
  }, [height, tweenCamera, width]);

  // Seleção feita fora do mapa (tabela de resultados) leva a câmera até a unidade.
  const lastFocused = useRef(null);
  useEffect(() => {
    if (!selected || lastFocused.current === selected.point.id) return;
    lastFocused.current = selected.point.id;
    focusOn(selected.x, selected.y, Math.max(cameraRef.current.zoom, 5));
  }, [selected, focusOn]);
  useEffect(() => { if (!selectedId) lastFocused.current = null; }, [selectedId]);

  // Desenho sob demanda (um quadro por mudança); sem laço contínuo.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !prepared) return undefined;
    cancelAnimationFrame(frameRef.current);
    frameRef.current = requestAnimationFrame(() => {
      try {
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas 2D indisponível neste navegador.');
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const pixelWidth = Math.round(width * dpr);
        const pixelHeight = Math.round(height * dpr);
        if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
        if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
        drawScene(ctx, { width, height, dpr, prepared, camera, geometry, palette, hoverCode: null, selectedCode: null, showLabels: false });
        hitsRef.current = drawPins(ctx, { width, height, camera, visible, clustering, selectedId, hoverId: hover?.id ?? null, isDark });
      } catch (error) {
        onRenderFailure?.(error);
      }
    });
    return () => cancelAnimationFrame(frameRef.current);
  }, [prepared, camera, geometry, palette, visible, clustering, selectedId, hover?.id, width, height, isDark, onRenderFailure]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const onWheel = event => {
      event.preventDefault();
      cancelAnimationFrame(tweenRef.current);
      const rect = canvas.getBoundingClientRect();
      const px = event.clientX - rect.left;
      const py = event.clientY - rect.top;
      setCamera(current => {
        const zoom = clamp(current.zoom * Math.exp(-event.deltaY * 0.0014), ZOOM_MIN, ZOOM_MAX);
        const ratio = zoom / current.zoom;
        // Zoom em direção ao cursor.
        return { ...current, zoom, panX: current.panX + (px - (width / 2 + current.panX)) * (1 - ratio), panY: current.panY + (py - (height / 2 + current.panY)) * (1 - ratio) };
      });
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [width, height, geo]);

  const localPoint = event => {
    const rect = canvasRef.current.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  const onPointerDown = event => {
    cancelAnimationFrame(tweenRef.current);
    const point = localPoint(event);
    pointersRef.current.set(event.pointerId, point);
    canvasRef.current.setPointerCapture?.(event.pointerId);
    if (pointersRef.current.size === 1) {
      gestureRef.current = { type: 'drag', startX: point.x, startY: point.y, lastX: point.x, lastY: point.y, moved: false, pan: event.shiftKey || event.button === 2 };
    } else if (pointersRef.current.size === 2) {
      const [a, b] = [...pointersRef.current.values()];
      gestureRef.current = { type: 'pinch', startDistance: Math.hypot(a.x - b.x, a.y - b.y), startZoom: cameraRef.current.zoom };
    }
  };
  const onPointerMove = event => {
    const point = localPoint(event);
    if (pointersRef.current.has(event.pointerId)) pointersRef.current.set(event.pointerId, point);
    const gesture = gestureRef.current;
    if (gesture?.type === 'pinch' && pointersRef.current.size >= 2) {
      const [a, b] = [...pointersRef.current.values()];
      const ratio = Math.hypot(a.x - b.x, a.y - b.y) / (gesture.startDistance || 1);
      setCamera(current => ({ ...current, zoom: clamp(gesture.startZoom * ratio, ZOOM_MIN, ZOOM_MAX) }));
      return;
    }
    if (gesture?.type === 'drag' && pointersRef.current.has(event.pointerId)) {
      const dx = point.x - gesture.lastX;
      const dy = point.y - gesture.lastY;
      gesture.lastX = point.x; gesture.lastY = point.y;
      if (Math.abs(point.x - gesture.startX) + Math.abs(point.y - gesture.startY) > 4) gesture.moved = true;
      if (gesture.moved) {
        setHover(null);
        setCamera(current => gesture.pan
          ? { ...current, panX: current.panX + dx, panY: current.panY + dy }
          : { ...current, yaw: current.yaw + dx * 0.35, tilt: clamp(current.tilt - dy * 0.25, 12, 82) });
      }
      return;
    }
    const hit = nearestHit(hitsRef.current, point.x, point.y);
    setHover(hit ? { id: hit.cluster ? null : hit.id, label: hit.label, count: hit.count, x: point.x, y: point.y } : null);
  };
  const finishPointer = (event, select) => {
    const point = localPoint(event);
    const gesture = gestureRef.current;
    pointersRef.current.delete(event.pointerId);
    if (select && gesture?.type === 'drag' && !gesture.moved && pointersRef.current.size === 0) {
      const hit = nearestHit(hitsRef.current, point.x, point.y, 6);
      if (hit && !hit.cluster) onSelectPoint?.(hit.id);
      else if (hit?.cluster) focusOn(hit.px, hit.py, cameraRef.current.zoom * 2.2);
    }
    if (pointersRef.current.size === 0 || gesture?.type === 'pinch') gestureRef.current = null;
  };
  const zoomBy = factor => tweenCamera({ zoom: clamp(cameraRef.current.zoom * factor, ZOOM_MIN, ZOOM_MAX) }, 220);
  const onKeyDown = event => {
    const actions = {
      ArrowLeft: () => tweenCamera({ yaw: cameraRef.current.yaw - 8 }, 160),
      ArrowRight: () => tweenCamera({ yaw: cameraRef.current.yaw + 8 }, 160),
      ArrowUp: () => tweenCamera({ tilt: clamp(cameraRef.current.tilt + 6, 12, 82) }, 160),
      ArrowDown: () => tweenCamera({ tilt: clamp(cameraRef.current.tilt - 6, 12, 82) }, 160),
      '+': () => zoomBy(1.3), '=': () => zoomBy(1.3), '-': () => zoomBy(1 / 1.3),
      '0': () => tweenCamera(DEFAULT_CAMERA, 600),
      Escape: () => onSelectPoint?.(null)
    };
    const action = actions[event.key];
    if (action) { event.preventDefault(); action(); }
  };

  const toggleClass = key => setHiddenClasses(current => {
    const next = new Set(current);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });
  const selectedPoint = selected?.point || null;

  return (
    <div className="facility3d" ref={containerRef}>
      <canvas
        ref={canvasRef}
        className="facility3d-canvas"
        style={{ width, height }}
        tabIndex={0}
        role="application"
        aria-label={`Mapa 3D com ${visible.length} estabelecimentos nas coordenadas publicadas pela consulta. Setas giram a vista, + e − aproximam, zero redefine, Escape fecha a seleção. A tabela de registros abaixo é a alternativa textual e permite selecionar unidades.`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={event => finishPointer(event, true)}
        onPointerCancel={event => finishPointer(event, false)}
        onPointerLeave={() => { if (!gestureRef.current) setHover(null); }}
        onKeyDown={onKeyDown}
        onContextMenu={event => event.preventDefault()}
      />
      {!geo && !geoError && <div className="facility3d-status" role="status">Carregando malhas das Unidades da Federação (IBGE)…</div>}
      {geoError && <div className="facility3d-status facility3d-status-error" role="alert"><AlertCircle size={16} /> {geoError} <button type="button" onClick={loadGeo}>Tentar novamente</button></div>}
      {hover && (
        <div className="facility3d-tooltip" style={{ left: Math.min(hover.x + 14, width - 220), top: Math.max(8, hover.y - 12) }}>
          <b>{hover.label}</b>{hover.count > 1 && <span>{hover.count} unidades · clique para aproximar</span>}
        </div>
      )}

      <div className="facility3d-panel glass-panel" data-open={panelOpen}>
        <button type="button" className="facility3d-panel-toggle" onClick={() => setPanelOpen(open => !open)} aria-expanded={panelOpen} aria-controls="facility3d-panel-body">
          <Layers3 size={15} /> Camadas e legenda
        </button>
        {panelOpen && <div id="facility3d-panel-body" className="facility3d-panel-body">
          <fieldset>
            <legend>Tipos de unidade</legend>
            {Object.entries(FACILITY_CLASSES).filter(([key]) => classCounts[key]).map(([key, info]) => (
              <label key={key} className="facility3d-chip" data-off={hiddenClasses.has(key)}>
                <input type="checkbox" checked={!hiddenClasses.has(key)} onChange={() => toggleClass(key)} />
                <i style={{ background: info.color }} aria-hidden="true" />
                <span>{info.label}</span><small>{classCounts[key]}</small>
              </label>
            ))}
            {!placed.length && <p className="facility3d-note">Sem unidades com coordenadas válidas nesta consulta.</p>}
          </fieldset>
          <fieldset>
            <legend>Camadas</legend>
            <label className="facility3d-switch"><input type="checkbox" checked={clustering} onChange={event => setClustering(event.target.checked)} /> Agrupar unidades próximas</label>
            <label className="facility3d-switch"><input type="checkbox" checked={showMesh} onChange={event => setShowMesh(event.target.checked)} /> Malha das UFs (IBGE)</label>
          </fieldset>
        </div>}
      </div>

      <div className="facility3d-controls glass-panel" role="group" aria-label="Controles do mapa 3D">
        <button type="button" aria-label="Aproximar" onClick={() => zoomBy(1.4)}><Plus size={16} /></button>
        <button type="button" aria-label="Afastar" onClick={() => zoomBy(1 / 1.4)}><Minus size={16} /></button>
        <button type="button" aria-label="Redefinir vista" onClick={() => tweenCamera(DEFAULT_CAMERA, 600)}><RotateCcw size={15} /></button>
      </div>

      {selectedPoint && (
        <aside className="facility3d-card glass-panel" aria-live="polite">
          <button type="button" className="facility3d-card-close" onClick={() => onSelectPoint?.(null)} aria-label="Fechar detalhes"><X size={15} /></button>
          <span className="facility3d-card-tag" style={{ '--tag': FACILITY_CLASSES[selected.cls].color }}>{FACILITY_CLASSES[selected.cls].label}</span>
          <h3>{selectedPoint.name}</h3>
          <dl>
            <dt>Tipo informado</dt><dd>{selectedPoint.category}</dd>
            <dt>Município / UF</dt><dd>{selectedPoint.city}{selectedPoint.uf ? ` · ${selectedPoint.uf}` : ''}</dd>
            <dt>CNES</dt><dd>{selectedPoint.id}</dd>
            <dt>Coordenadas</dt><dd>{selectedPoint.lat.toFixed(5)}, {selectedPoint.lng.toFixed(5)}</dd>
          </dl>
        </aside>
      )}
      <p className="facility3d-hint">Arraste para girar · Shift + arraste para mover · Roda ou pinça para zoom</p>
    </div>
  );
}

/** Desenha marcadores 3D (haste, base e esfera de vidro) e agrupamentos; devolve áreas para interação. */
function drawPins(ctx, { width, height, camera, visible, clustering, selectedId, hoverId, isDark }) {
  const view = makeView({ width, height, ...camera });
  const stem = 0.05 / Math.pow(Math.max(camera.zoom, 1), 0.55);
  const projected = visible.map(entry => {
    const ground = projectPoint(view, entry.x, entry.y, 0);
    const head = projectPoint(view, entry.x, entry.y, stem);
    return { entry, sx: head.sx, sy: head.sy, hy: head.sy, gx: ground.sx, gy: ground.sy, depth: head.depth };
  });
  const groups = clustering && camera.zoom < 12
    ? clusterScreenPoints(projected, 40)
    : projected.map(item => ({ members: [item], count: 1, sx: item.sx, sy: item.sy, hy: item.hy, depth: item.depth }));
  groups.sort((a, b) => b.depth - a.depth);

  const hits = [];
  for (const group of groups) {
    if (group.count === 1) {
      const item = group.members[0];
      const { entry } = item;
      const color = FACILITY_CLASSES[entry.cls].color;
      const isSelected = String(entry.point.id) === String(selectedId);
      const isHover = entry.point.id === hoverId;
      const radius = isSelected ? 9 : isHover ? 8 : 6;
      // Sombra projetada no terreno e haste.
      ctx.fillStyle = isDark ? 'rgba(0,10,25,.42)' : 'rgba(8,50,80,.22)';
      ctx.beginPath();
      if (typeof ctx.ellipse === 'function') ctx.ellipse(item.gx, item.gy, radius * 0.9, radius * 0.35, 0, 0, Math.PI * 2);
      else ctx.arc(item.gx, item.gy, radius * 0.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.7;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(item.gx, item.gy);
      ctx.lineTo(item.sx, item.sy + radius * 0.6);
      ctx.stroke();
      ctx.globalAlpha = 1;
      if (isSelected) {
        ctx.shadowColor = color; ctx.shadowBlur = 18;
      }
      glassBead(ctx, item.sx, item.sy, radius, color);
      ctx.shadowBlur = 0;
      if (isSelected) {
        ctx.strokeStyle = isDark ? '#ffffff' : '#0b3a5c';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(item.sx, item.sy, radius + 4, 0, Math.PI * 2); ctx.stroke();
      }
      hits.push({ id: entry.point.id, x: item.sx, y: item.sy, r: radius + 2, label: entry.point.name, count: 1, cluster: false });
    } else {
      const radius = Math.min(26, 13 + Math.log2(group.count) * 3);
      const classes = {};
      for (const member of group.members) classes[member.entry.cls] = (classes[member.entry.cls] || 0) + 1;
      const dominant = Object.entries(classes).sort((a, b) => b[1] - a[1])[0][0];
      const color = FACILITY_CLASSES[dominant].color;
      ctx.fillStyle = isDark ? 'rgba(0,10,25,.4)' : 'rgba(8,50,80,.2)';
      ctx.beginPath();
      if (typeof ctx.ellipse === 'function') ctx.ellipse(group.sx, group.sy + radius + 6, radius * 0.9, radius * 0.3, 0, 0, Math.PI * 2);
      else ctx.arc(group.sx, group.sy + radius + 6, radius * 0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowColor = color; ctx.shadowBlur = 12;
      glassBead(ctx, group.sx, group.sy, radius, color);
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 12px "Bricolage Grotesque", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(group.count > 999 ? `${Math.round(group.count / 100) / 10}k` : String(group.count), group.sx, group.sy + 0.5);
      // Centro real do grupo no plano (média das coordenadas projetadas), para aproximar a câmera.
      const px = group.members.reduce((sum, member) => sum + member.entry.x, 0) / group.count;
      const py = group.members.reduce((sum, member) => sum + member.entry.y, 0) / group.count;
      hits.push({ id: null, x: group.sx, y: group.sy, r: radius, label: `${group.count} estabelecimentos agrupados`, count: group.count, cluster: true, px, py });
    }
  }
  return hits;
}

function glassBead(ctx, x, y, r, color) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  if (typeof ctx.createRadialGradient === 'function') {
    const body = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
    body.addColorStop(0, 'rgba(255,255,255,.95)');
    body.addColorStop(0.35, color);
    body.addColorStop(1, color);
    ctx.fillStyle = body;
  } else {
    ctx.fillStyle = color;
  }
  ctx.fill();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = 'rgba(255,255,255,.85)';
  ctx.stroke();
}
