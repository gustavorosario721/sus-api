// Núcleo puro (sem DOM/WebGL) da cena 3D imersiva do mapa: terreno, céu, luz,
// níveis de qualidade adaptativos, câmera do tour e seleção por viewport.
// Fica separado do componente para ser testável em Node e reaproveitável.

// Relevo (Terrarium, AWS Open Data) e imagem de satélite (Esri World Imagery).
export const DEM_TILES = Object.freeze(['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png']);
export const SATELLITE_TILES = Object.freeze(['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}']);
export const DEM_ATTRIBUTION = 'Relevo: Mapzen/Terrarium (AWS Open Data)';
export const SATELLITE_ATTRIBUTION = 'Imagem: Esri, Maxar, Earthstar Geographics';

export const DEFAULT_EXAGGERATION = 2;
export const MIN_EXAGGERATION = 1;
export const MAX_EXAGGERATION = 4;
export const DEFAULT_SUN_AZIMUTH = 215;

// Do mais rico ao mais leve. O governador só desce de nível, nunca sobe, para evitar oscilação.
export const QUALITY_LEVELS = Object.freeze([
  Object.freeze({ id: 'high', label: 'Alta', maxPixelRatio: 2, terrain: true, hillshade: true, buildings: true, glow: true, antialias: true }),
  Object.freeze({ id: 'balanced', label: 'Equilibrada', maxPixelRatio: 1.5, terrain: true, hillshade: true, buildings: true, glow: false, antialias: false }),
  Object.freeze({ id: 'lite', label: 'Leve', maxPixelRatio: 1, terrain: true, hillshade: false, buildings: false, glow: false, antialias: false }),
  Object.freeze({ id: 'minimal', label: 'Mínima', maxPixelRatio: 1, terrain: false, hillshade: false, buildings: false, glow: false, antialias: false })
]);

export const QUALITY_OPTIONS = Object.freeze([
  { value: 'auto', label: 'Automática' },
  ...QUALITY_LEVELS.slice(0, 3).map(level => ({ value: level.id, label: level.label }))
]);

export function qualityIndexById(id) {
  const index = QUALITY_LEVELS.findIndex(level => level.id === id);
  return index < 0 ? 0 : index;
}

/**
 * Escolhe o nível inicial pela capacidade declarada do aparelho.
 * Todos os campos são opcionais: navegadores que não expõem deviceMemory caem no padrão.
 */
export function initialQualityIndex({ deviceMemory, hardwareConcurrency, saveData = false, mobile = false, devicePixelRatio = 1 } = {}) {
  if (saveData) return 2;
  const memory = Number(deviceMemory);
  const cores = Number(hardwareConcurrency);
  if (Number.isFinite(memory) && memory > 0 && memory <= 2) return 2;
  if (Number.isFinite(cores) && cores > 0 && cores <= 2) return 2;
  if (mobile) return 1;
  if (Number.isFinite(memory) && memory > 0 && memory <= 4) return 1;
  if (Number.isFinite(cores) && cores > 0 && cores <= 4) return 1;
  if (Number(devicePixelRatio) > 2.5) return 1;
  return 0;
}

/**
 * Governador de desempenho: recebe amostras de FPS medidas durante o movimento da câmera
 * e devolve quantos níveis descer (0 ou 1). Duas amostras ruins seguidas derrubam um nível.
 */
export function createQualityGovernor({ lowFps = 28, strikesToDrop = 2, minIndex = 0, maxIndex = QUALITY_LEVELS.length - 1 } = {}) {
  let strikes = 0;
  return {
    sample(fps, currentIndex) {
      if (!Number.isFinite(fps) || fps <= 0 || currentIndex >= maxIndex) { strikes = 0; return currentIndex; }
      if (fps < lowFps) strikes += 1; else strikes = 0;
      if (strikes >= strikesToDrop) {
        strikes = 0;
        return Math.min(maxIndex, Math.max(minIndex, currentIndex + 1));
      }
      return currentIndex;
    },
    reset() { strikes = 0; }
  };
}

export function effectivePixelRatio(level, devicePixelRatio = 1) {
  const ratio = Number(devicePixelRatio);
  const safe = Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
  return Math.min(safe, level.maxPixelRatio);
}

export function clampExaggeration(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return DEFAULT_EXAGGERATION;
  return Math.min(MAX_EXAGGERATION, Math.max(MIN_EXAGGERATION, number));
}

// Atmosfera visível só no globo (zoom baixo); some ao entrar na projeção Mercator.
const ATMOSPHERE = ['interpolate', ['linear'], ['zoom'], 0, 1, 5.5, 0.9, 8, 0];

export function skySpec(dark) {
  return dark
    ? {
        'sky-color': '#071a2b', 'horizon-color': '#1d4560', 'fog-color': '#0d2a3f',
        'fog-ground-blend': 0.55, 'horizon-fog-blend': 0.6, 'sky-horizon-blend': 0.7, 'atmosphere-blend': ATMOSPHERE
      }
    : {
        'sky-color': '#69b8e3', 'horizon-color': '#e6f4fa', 'fog-color': '#eef7fb',
        'fog-ground-blend': 0.6, 'horizon-fog-blend': 0.7, 'sky-horizon-blend': 0.6, 'atmosphere-blend': ATMOSPHERE
      };
}

export function lightSpec(azimuth, dark = false) {
  const az = ((Number(azimuth) % 360) + 360) % 360;
  return {
    anchor: 'map',
    position: [1.5, Number.isFinite(az) ? az : DEFAULT_SUN_AZIMUTH, 42],
    color: dark ? '#b9d4ee' : '#fff6e5',
    intensity: dark ? 0.32 : 0.46
  };
}

export function buildingColorExpression(dark) {
  const ramp = dark
    ? ['#27465a', '#3a6178', '#5d8aa3']
    : ['#d8dfe3', '#bfcbd2', '#9fb3bf'];
  return ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 8], 0, ramp[0], 40, ramp[1], 160, ramp[2]];
}

export const BUILDING_HEIGHT = ['coalesce', ['get', 'render_height'], 8];
export const BUILDING_BASE = ['coalesce', ['get', 'render_min_height'], 0];

/** Arredonda o zoom em degraus para não regenerar geometria a cada fração de zoom. */
export function quantizeZoom(zoom, step = 0.5) {
  const value = Number(zoom);
  if (!Number.isFinite(value)) return 4;
  return Math.round(value / step) * step;
}

/**
 * Seleciona os pontos dentro do viewport (com margem). Abaixo de `allBelowZoom` devolve todos,
 * porque em visão continental tudo cabe na tela e o cálculo de bounds no globo não é confiável.
 */
export function pointsInView(points, bounds, { zoom = 4, marginDeg = 1.5, allBelowZoom = 5 } = {}) {
  if (!bounds || zoom < allBelowZoom) return points;
  const west = bounds.west - marginDeg;
  const east = bounds.east + marginDeg;
  const south = bounds.south - marginDeg;
  const north = bounds.north + marginDeg;
  return points.filter(point => point.lat >= south && point.lat <= north && point.lon >= west && point.lon <= east);
}

export function orbitBearing(startBearing, elapsedMs, degPerSec = 5) {
  const value = (Number(startBearing) || 0) + (Math.max(0, elapsedMs) / 1000) * degPerSec;
  return ((value % 360) + 360) % 360;
}

export function tourStep(index, length, direction = 1) {
  if (!Number.isInteger(length) || length <= 0) return 0;
  const base = Number.isInteger(index) ? index : 0;
  return (((base + direction) % length) + length) % length;
}

export const CAMERA_PRESETS = Object.freeze({
  aerial: { pitch: 58, label: 'Aérea' },
  ground: { pitch: 78, label: 'Rasante' },
  top: { pitch: 0, label: 'Planta' }
});

/** Parâmetros do voo cinematográfico até um atrativo. */
export function attractionCamera(point, currentBearing = 0, reducedMotion = false) {
  return {
    center: [point.lon, point.lat],
    zoom: 15.2,
    pitch: 68,
    bearing: (((Number(currentBearing) || 0) + 38) % 360 + 360) % 360,
    duration: reducedMotion ? 0 : 3600,
    curve: 1.55,
    essential: true
  };
}
