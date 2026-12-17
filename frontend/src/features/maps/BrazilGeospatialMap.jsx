import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Compass, Layers3, ListChecks, LoaderCircle, MapPinned, Orbit, Pause, Play, RotateCcw, SkipBack, SkipForward, X } from 'lucide-react';
import { getGeoStateMunicipalities } from '../../api.js';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { formatNumber } from '../../lib/data.js';
import { UF_CODE_BY_SIGLA, UF_TABLE, municipalityCodeFromFeature, stateCodeFromFeature, ufByCode } from '../../geo3d/territories.js';
import { facilityPointCollection, geometryBounds, municipalityMapCollection, stateMapCollection, touristPointCollection } from './mapGeoData.js';
import { TOURIST_ATTRACTIONS } from './touristAttractions.js';
import { HEATMAP_LEGEND, heatmapLegendGradient, heatmapColorExpression } from './heatmapScale.js';
import { CHRIST_REDEEMER_ID, touristModelCollection, touristModelSummary } from './tourist3d.js';
import {
  BUILDING_BASE, BUILDING_HEIGHT, CAMERA_PRESETS, DEFAULT_EXAGGERATION, DEFAULT_SUN_AZIMUTH, DEM_ATTRIBUTION, DEM_TILES,
  QUALITY_LEVELS, QUALITY_OPTIONS, SATELLITE_ATTRIBUTION, SATELLITE_TILES, attractionCamera, buildingColorExpression,
  clampExaggeration, createQualityGovernor, effectivePixelRatio, initialQualityIndex, lightSpec, orbitBearing,
  pointsInView, qualityIndexById, quantizeZoom, skySpec, tourStep
} from './immersive.js';
import 'maplibre-gl/dist/maplibre-gl.css';
import './BrazilGeospatialMap.css';

const LIGHT_STYLE = 'https://tiles.openfreemap.org/styles/positron';
const DARK_STYLE = 'https://tiles.openfreemap.org/styles/dark';
const BRAZIL_VIEW = { center_lat: -14.2, center_lng: -51.9, zoom: 3.15, bearing: -5 };
const EMPTY_COLLECTION = { type: 'FeatureCollection', features: [] };
const ATTRACTION_BY_ID = new Map(TOURIST_ATTRACTIONS.map(point => [point.id, point]));
const CATEGORY_COLORS = {
  Natureza: '#16846c', História: '#bd7a32', Cultura: '#7253af',
  Museu: '#167d9a', Praia: '#147cae', Arquitetura: '#b34d72'
};
const OVERLAY_SOURCES = ['dem', 'dem-hillshade', 'satellite'];
const prefersReducedMotion = () => (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)
  || (typeof document !== 'undefined' && document.documentElement.dataset.reduceMotion === 'true');

function isDarkTheme() {
  return typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark';
}

function safeText(value, fallback = '') {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function normalizedPlaceName(value) {
  return String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLocaleLowerCase('pt-BR');
}

function areaName(feature, level) {
  const properties = feature?.properties || {};
  if (level === 'state') return ufByCode(properties.code || stateCodeFromFeature(feature))?.nome || safeText(properties.name, 'Unidade da Federação');
  return safeText(properties.name, 'Município');
}

function categoryExpression() {
  return ['match', ['get', 'category'],
    'Natureza', CATEGORY_COLORS.Natureza, 'História', CATEGORY_COLORS.História, 'Cultura', CATEGORY_COLORS.Cultura,
    'Museu', CATEGORY_COLORS.Museu, 'Praia', CATEGORY_COLORS.Praia, 'Arquitetura', CATEGORY_COLORS.Arquitetura,
    '#7253af'
  ];
}

// Com relevo real, extrusões e modelos já nascem sobre o terreno. A altura extra
// só existe quando a camada epidemiológica extrude a UF/município sob o atrativo.
function touristGroundHeight(point, context) {
  const { selectedState, layers, hasEpidemiology, municipalityFeatures, stateFeatures, maxStateCount, maxMunicipalityCount, municipalityCount } = context;
  const code = String(UF_CODE_BY_SIGLA[point.uf] || '');
  if (!(layers.epidemiology && hasEpidemiology)) return 0;
  if (selectedState && code !== String(selectedState)) return 0;
  if (selectedState && !municipalityCount) return 0;
  const area = selectedState
    ? municipalityFeatures.features.find(feature =>
        String(feature.properties.stateCode || '') === code
        && normalizedPlaceName(areaName(feature, 'municipality')) === normalizedPlaceName(point.municipality))
    : stateFeatures.features.find(feature => String(feature.properties.code) === code);
  if (!area) return 0;
  const max = Math.max(1, selectedState ? maxMunicipalityCount : maxStateCount);
  if (area.properties.hasData === false) return 9000;
  const records = Number(area.properties.records) || 0;
  return 9000 + 86000 * Math.min(1, Math.max(0, records) / max);
}

function countColorExpression(maxValue) {
  const a = Math.max(1, Math.ceil(maxValue * 0.25));
  const b = Math.max(a + 1, Math.ceil(maxValue * 0.5));
  const c = Math.max(b + 1, Math.ceil(maxValue * 0.75));
  return ['case', ['==', ['get', 'hasData'], false], '#a8b6c2',
    ['step', ['get', 'records'], '#d5edf0', a, '#9ed8dd', b, '#50aebc', c, '#116d83']];
}

function countHeightExpression(maxValue) {
  return ['case', ['==', ['get', 'hasData'], false], 9000,
    ['interpolate', ['linear'], ['get', 'records'], 0, 9000, Math.max(1, maxValue), 95000]];
}

function addSources(map) {
  const add = (id, spec) => { if (!map.getSource(id)) map.addSource(id, spec); };
  add('dem', { type: 'raster-dem', tiles: [...DEM_TILES], encoding: 'terrarium', tileSize: 256, maxzoom: 12, attribution: DEM_ATTRIBUTION });
  add('dem-hillshade', { type: 'raster-dem', tiles: [...DEM_TILES], encoding: 'terrarium', tileSize: 256, maxzoom: 10 });
  add('satellite', { type: 'raster', tiles: [...SATELLITE_TILES], tileSize: 256, maxzoom: 17, attribution: SATELLITE_ATTRIBUTION });
  add('br-states', { type: 'geojson', data: EMPTY_COLLECTION, promoteId: 'code' });
  add('br-municipalities', { type: 'geojson', data: EMPTY_COLLECTION, promoteId: 'code' });
  add('health-points', { type: 'geojson', data: EMPTY_COLLECTION, cluster: true, clusterMaxZoom: 9, clusterRadius: 48 });
  add('health-density-points', { type: 'geojson', data: EMPTY_COLLECTION });
  add('tourism-points', { type: 'geojson', data: EMPTY_COLLECTION });
  add('tourism-models', { type: 'geojson', data: EMPTY_COLLECTION, tolerance: 0 });
}

function firstSymbolId(map) {
  return map.getStyle()?.layers?.find(candidate => candidate.type === 'symbol')?.id;
}

function addLayer(map, layer, belowLabels = false) {
  if (map.getLayer(layer.id)) return;
  map.addLayer(layer, belowLabels ? firstSymbolId(map) : undefined);
}

function textPaint(dark, halo = 1.4) {
  return { 'text-color': dark ? '#f4f8fb' : '#18394c', 'text-halo-color': dark ? '#102332' : '#ffffff', 'text-halo-width': halo };
}

function addLayers(map, dark) {
  const lineColor = dark ? '#b9d5df' : '#ffffff';
  const noChristPin = ['!=', ['get', 'id'], CHRIST_REDEEMER_ID];
  addLayer(map, { id: 'satellite', type: 'raster', source: 'satellite', layout: { visibility: 'none' }, paint: { 'raster-fade-duration': 150 } },
    false);
  if (map.getLayer('satellite')) {
    const bottom = map.getStyle().layers[0]?.id;
    if (bottom && bottom !== 'satellite') map.moveLayer('satellite', bottom);
  }
  addLayer(map, {
    id: 'terrain-hillshade', type: 'hillshade', source: 'dem-hillshade', layout: { visibility: 'none' },
    paint: {
      'hillshade-exaggeration': 0.42, 'hillshade-illumination-direction': 315,
      'hillshade-shadow-color': dark ? '#020b12' : '#41566a', 'hillshade-highlight-color': dark ? '#6a8ea6' : '#ffffff',
      'hillshade-accent-color': dark ? '#0b2233' : '#6f8696'
    }
  }, true);
  addLayer(map, { id: 'state-fill', type: 'fill', source: 'br-states', paint: { 'fill-color': '#54a7b8', 'fill-opacity': 0.22 } }, true);
  addLayer(map, {
    id: 'state-extrusion', type: 'fill-extrusion', source: 'br-states', layout: { visibility: 'none' },
    paint: { 'fill-extrusion-color': countColorExpression(1), 'fill-extrusion-height': countHeightExpression(1), 'fill-extrusion-base': 0, 'fill-extrusion-opacity': 0.94, 'fill-extrusion-vertical-gradient': true }
  }, true);
  addLayer(map, { id: 'municipality-fill', type: 'fill', source: 'br-municipalities', layout: { visibility: 'none' }, paint: { 'fill-color': '#4b9cad', 'fill-opacity': 0.26 } }, true);
  addLayer(map, {
    id: 'municipality-extrusion', type: 'fill-extrusion', source: 'br-municipalities', layout: { visibility: 'none' },
    paint: { 'fill-extrusion-color': countColorExpression(1), 'fill-extrusion-height': countHeightExpression(1), 'fill-extrusion-base': 0, 'fill-extrusion-opacity': 0.95, 'fill-extrusion-vertical-gradient': true }
  }, true);
  addLayer(map, { id: 'state-glow', type: 'line', source: 'br-states', paint: { 'line-color': '#38d4df', 'line-width': 5, 'line-blur': 4, 'line-opacity': 0.22 } }, true);
  addLayer(map, { id: 'state-lines', type: 'line', source: 'br-states', paint: { 'line-color': lineColor, 'line-width': 1.2, 'line-opacity': 0.95 } }, true);
  addLayer(map, { id: 'state-selection', type: 'line', source: 'br-states', filter: ['==', ['get', 'code'], ''], paint: { 'line-color': '#38d4df', 'line-width': 3.2 } }, true);
  addLayer(map, { id: 'municipality-lines', type: 'line', source: 'br-municipalities', layout: { visibility: 'none' }, paint: { 'line-color': lineColor, 'line-width': 0.8, 'line-opacity': 0.9 } }, true);
  addLayer(map, { id: 'municipality-selection', type: 'line', source: 'br-municipalities', filter: ['==', ['get', 'code'], ''], layout: { visibility: 'none' }, paint: { 'line-color': '#38d4df', 'line-width': 3 } }, true);
  addLayer(map, {
    id: 'health-density', type: 'heatmap', source: 'health-density-points', layout: { visibility: 'none' },
    paint: {
      'heatmap-weight': 0.7, 'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 3, 0.7, 9, 1.8],
      'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 3, 18, 9, 32], 'heatmap-opacity': 0.72, 'heatmap-color': heatmapColorExpression()
    }
  }, true);

  // Prédios 3D reais da base vetorial (zoom alto). Descobre a fonte vetorial do estilo em vez de assumir o nome.
  const vectorSource = Object.entries(map.getStyle()?.sources || {}).find(([, spec]) => spec.type === 'vector')?.[0];
  if (vectorSource) {
    for (const layer of map.getStyle().layers) if (layer.type === 'fill-extrusion' && layer.id.includes('building')) map.setLayoutProperty(layer.id, 'visibility', 'none');
    try {
      addLayer(map, {
        id: 'immersive-buildings', type: 'fill-extrusion', source: vectorSource, 'source-layer': 'building', minzoom: 13.5,
        filter: ['!=', ['get', 'hide_3d'], true],
        paint: {
          'fill-extrusion-color': buildingColorExpression(dark), 'fill-extrusion-height': BUILDING_HEIGHT, 'fill-extrusion-base': BUILDING_BASE,
          'fill-extrusion-opacity': ['interpolate', ['linear'], ['zoom'], 13.5, 0, 15, 0.9], 'fill-extrusion-vertical-gradient': true
        }
      }, true);
    } catch { /* base sem camada "building": segue sem prédios */ }
  }

  addLayer(map, { id: 'health-clusters', type: 'circle', source: 'health-points', filter: ['has', 'point_count'],
    paint: { 'circle-color': '#087c9e', 'circle-radius': ['step', ['get', 'point_count'], 16, 20, 20, 100, 25, 500, 31], 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2, 'circle-opacity': 0.92, 'circle-pitch-alignment': 'viewport' } });
  addLayer(map, { id: 'health-cluster-count', type: 'symbol', source: 'health-points', filter: ['has', 'point_count'],
    layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-size': 12, 'text-font': ['Noto Sans Regular'] }, paint: { 'text-color': '#ffffff' } });
  addLayer(map, { id: 'health-point', type: 'circle', source: 'health-points', filter: ['!', ['has', 'point_count']],
    paint: { 'circle-color': '#087c9e', 'circle-radius': 5.5, 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.8 } });

  // Atrativos: anel no chão (halo) + modelo 3D + rótulos.
  addLayer(map, { id: 'tourism-halo', type: 'circle', source: 'tourism-points',
    paint: { 'circle-color': categoryExpression(), 'circle-opacity': 0.2, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 14, 10, 24, 15, 40], 'circle-pitch-alignment': 'map', 'circle-blur': 0.6 } });
  addLayer(map, { id: 'tourism-point', type: 'circle', source: 'tourism-points', filter: noChristPin,
    paint: { 'circle-color': categoryExpression(), 'circle-radius': 9, 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2.4, 'circle-opacity': 0.96 } });
  addLayer(map, { id: 'tourism-3d', type: 'fill-extrusion', source: 'tourism-models',
    paint: { 'fill-extrusion-color': ['get', 'color'], 'fill-extrusion-height': ['get', 'height'], 'fill-extrusion-base': ['get', 'base'], 'fill-extrusion-opacity': 0.98, 'fill-extrusion-vertical-gradient': true } });
  addLayer(map, { id: 'christ-redentor-point', type: 'circle', source: 'tourism-points', filter: ['==', ['get', 'id'], CHRIST_REDEEMER_ID],
    paint: { 'circle-color': '#e9e6dc', 'circle-radius': 8.5, 'circle-stroke-color': '#8c8980', 'circle-stroke-width': 2.2 } });
  addLayer(map, { id: 'christ-redentor-label', type: 'symbol', source: 'tourism-points', minzoom: 3.0, filter: ['==', ['get', 'id'], CHRIST_REDEEMER_ID],
    layout: { 'text-field': 'Cristo Redentor', 'text-size': 12, 'text-font': ['Noto Sans Bold'], 'text-offset': [0, 1.35], 'text-anchor': 'top' }, paint: textPaint(dark, 1.6) });
  addLayer(map, { id: 'tourism-municipality-label', type: 'symbol', source: 'tourism-points', minzoom: 3.6, maxzoom: 5.4, filter: noChristPin,
    layout: { 'text-field': ['coalesce', ['get', 'municipality'], ''], 'text-size': 10.5, 'text-font': ['Noto Sans Regular'], 'text-offset': [0, 1.25], 'text-anchor': 'top', 'text-max-width': 8 }, paint: textPaint(dark) });
  addLayer(map, { id: 'tourism-label', type: 'symbol', source: 'tourism-points', minzoom: 5.4, filter: noChristPin,
    layout: { 'text-field': ['get', 'name'], 'text-size': 11, 'text-font': ['Noto Sans Regular'], 'text-offset': [0, 1.25], 'text-anchor': 'top', 'text-max-width': 10 }, paint: textPaint(dark) });
  addLayer(map, { id: 'state-labels', type: 'symbol', source: 'br-states', minzoom: 2.6, maxzoom: 6.3,
    layout: { 'text-field': ['get', 'name'], 'text-size': ['interpolate', ['linear'], ['zoom'], 2.6, 9, 5, 12], 'text-font': ['Noto Sans Bold'], 'text-max-width': 6.5, 'text-line-height': 1.1, 'text-padding': 4 }, paint: textPaint(dark, 1.8) });
  addLayer(map, { id: 'municipality-labels', type: 'symbol', source: 'br-municipalities', minzoom: 6.2, layout: { visibility: 'none', 'text-field': ['get', 'name'], 'text-size': ['interpolate', ['linear'], ['zoom'], 6.2, 9, 9, 12], 'text-font': ['Noto Sans Regular'], 'text-max-width': 9 }, paint: textPaint(dark, 1.25) });
}

function setVisibility(map, id, visible) {
  if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none');
}

// Visibilidade das camadas de dados conforme modo, camadas escolhidas e território selecionado.
function syncLayers(map, { threeD, layers, selectedState, municipalitiesLoaded, hasEpidemiology, level }) {
  const showMunicipalities = Boolean(selectedState) && municipalitiesLoaded;
  const statesOn = !showMunicipalities;
  const epiOn = layers.epidemiology && hasEpidemiology;
  const stateShape = layers.stateBoundaries || epiOn;
  const muniShape = layers.municipalBoundaries || epiOn;
  const extrude = threeD && epiOn;
  setVisibility(map, 'state-fill', statesOn && stateShape && !extrude);
  setVisibility(map, 'state-extrusion', statesOn && extrude);
  setVisibility(map, 'state-lines', statesOn && layers.stateBoundaries);
  setVisibility(map, 'state-glow', statesOn && layers.stateBoundaries && threeD && level.glow);
  setVisibility(map, 'state-selection', layers.stateBoundaries && Boolean(selectedState));
  setVisibility(map, 'municipality-fill', showMunicipalities && muniShape && !extrude);
  setVisibility(map, 'municipality-extrusion', showMunicipalities && extrude);
  setVisibility(map, 'municipality-lines', showMunicipalities && layers.municipalBoundaries);
  setVisibility(map, 'municipality-selection', showMunicipalities && layers.municipalBoundaries);
  setVisibility(map, 'health-density', layers.facilityDensity);
  setVisibility(map, 'health-clusters', layers.healthFacilities);
  setVisibility(map, 'health-cluster-count', layers.healthFacilities);
  setVisibility(map, 'health-point', layers.healthFacilities);
  setVisibility(map, 'tourism-3d', threeD && (layers.tourism || layers.christRedeemer));
  setVisibility(map, 'tourism-halo', layers.tourism || layers.christRedeemer);
  setVisibility(map, 'tourism-point', layers.tourism && !threeD);
  setVisibility(map, 'christ-redentor-point', layers.christRedeemer && !threeD);
  setVisibility(map, 'christ-redentor-label', layers.christRedeemer);
  setVisibility(map, 'tourism-label', layers.tourism);
  setVisibility(map, 'tourism-municipality-label', layers.tourism);
  setVisibility(map, 'state-labels', layers.cities && statesOn);
  setVisibility(map, 'municipality-labels', layers.cities && showMunicipalities);
  // Halo respeita os dois interruptores: Cristo à parte dos demais.
  const hidden = [];
  if (!layers.tourism) hidden.push(...TOURIST_ATTRACTIONS.map(point => point.id).filter(id => id !== CHRIST_REDEEMER_ID));
  if (!layers.christRedeemer) hidden.push(CHRIST_REDEEMER_ID);
  if (map.getLayer('tourism-halo')) map.setFilter('tourism-halo', hidden.length ? ['!', ['in', ['get', 'id'], ['literal', hidden]]] : null);
}

function createPopupNode(maplibre, properties, { onVisit } = {}) {
  const content = document.createElement('div');
  content.className = 'geospatial-popup';
  const title = document.createElement('strong');
  title.textContent = safeText(properties.name, 'Local sem nome publicado');
  content.appendChild(title);
  const detail = document.createElement('span');
  detail.textContent = [safeText(properties.municipality || properties.city), safeText(properties.uf), safeText(properties.category),
    properties.facilityCode ? `CNES: ${properties.facilityCode}` : ''].filter(Boolean).join(' · ');
  if (detail.textContent) content.appendChild(detail);
  const modelTitle = safeText(properties.modelTitle);
  if (modelTitle) {
    const model = document.createElement('small');
    model.textContent = modelTitle;
    model.style.color = '#4f8191';
    content.appendChild(model);
  }
  if (properties.source && properties.sourceUrl) {
    const source = document.createElement('small');
    source.textContent = `Fonte: ${safeText(properties.source, 'Fonte pública')}`;
    content.appendChild(source);
    if (/^https:\/\/www\.openstreetmap\.org\/(node|way|relation)\/[1-9]\d*$/.test(properties.sourceUrl)) {
      const link = document.createElement('a');
      link.href = properties.sourceUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = 'Consultar referência no OpenStreetMap';
      content.appendChild(link);
      const attribution = document.createElement('small');
      attribution.textContent = '© colaboradores do OpenStreetMap · licença ODbL 1.0';
      content.appendChild(attribution);
    }
  }
  if (onVisit) {
    const visit = document.createElement('button');
    visit.type = 'button';
    visit.className = 'geospatial-popup-action';
    visit.textContent = 'Sobrevoar em 3D';
    visit.addEventListener('click', onVisit);
    content.appendChild(visit);
  }
  return content;
}

function asInitialLayers(value, defaults) {
  const source = Array.isArray(value)
    ? Object.fromEntries(value.filter(layer => layer && typeof layer.key === 'string').map(layer => [
      ({ 'facility-density': 'facilityDensity', 'health-facilities': 'healthFacilities' })[layer.key] || layer.key, Boolean(layer.enabled)]))
    : value;
  if (!source || typeof source !== 'object') return defaults;
  return { ...defaults, ...source };
}

function detectInitialQuality() {
  if (typeof window === 'undefined') return 0;
  return initialQualityIndex({
    deviceMemory: navigator.deviceMemory, hardwareConcurrency: navigator.hardwareConcurrency,
    saveData: Boolean(navigator.connection?.saveData), mobile: window.matchMedia('(max-width: 680px)').matches,
    devicePixelRatio: window.devicePixelRatio
  });
}

export default function BrazilGeospatialMap({
  statesGeojson, facilities = [], epidemiologyData = null, context = {}, unitLabel = 'registros na página',
  mode = '3d', compact = false, showLayerPanel = true, initialView = null, initialLayers = null,
  selectedPointId, onSelectPoint, onViewChange, onLayersChange, onRenderFailure, onTerritorySelect
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const maplibreRef = useRef(null);
  const requestSequenceRef = useRef(0);
  const cameraMemoryRef = useRef(BRAZIL_VIEW);
  const failureReportedRef = useRef(false);
  const everReadyRef = useRef(false);
  const appliedRef = useRef({});
  const baseLayerIdsRef = useRef([]);
  const orbitRef = useRef({ frame: 0 });
  const tourRef = useRef({ token: 0, timer: 0, playing: false, index: null });
  const visibleRef = useRef(true);
  const governorRef = useRef(createQualityGovernor());
  const modelKeyRef = useRef('');
  const [theme, setTheme] = useState(isDarkTheme() ? 'dark' : 'light');
  const [ready, setReady] = useState(false);
  const [sceneEpoch, setSceneEpoch] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [terrainUnavailable, setTerrainUnavailable] = useState(false);
  const terrainFailedRef = useRef(false);
  const [selectedState, setSelectedState] = useState(null);
  const [selectedTerritory, setSelectedTerritory] = useState(null);
  const [municipalities, setMunicipalities] = useState(null);
  const [municipalityStatus, setMunicipalityStatus] = useState({ loading: false, error: '' });
  const [qualityChoice, setQualityChoice] = useState('auto');
  const [autoQuality, setAutoQuality] = useState(detectInitialQuality);
  const [exaggeration, setExaggeration] = useState(DEFAULT_EXAGGERATION);
  const [sun, setSun] = useState(DEFAULT_SUN_AZIMUTH);
  const [satellite, setSatellite] = useState(false);
  const [orbiting, setOrbiting] = useState(false);
  const [tourIndex, setTourIndex] = useState(null);
  const [tourPlaying, setTourPlaying] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState('Todos');
  const dark = theme === 'dark';
  const threeD = mode === '3d';
  const levelIndex = qualityChoice === 'auto' ? autoQuality : qualityIndexById(qualityChoice);
  const level = QUALITY_LEVELS[levelIndex];

  const layerDefaults = useMemo(() => ({
    healthFacilities: facilities.length > 0, facilityDensity: false, tourism: true, christRedeemer: true,
    stateBoundaries: true, municipalBoundaries: true, cities: true, epidemiology: Boolean(epidemiologyData)
  }), [facilities.length, Boolean(epidemiologyData)]);
  const [layers, setLayers] = useState(layerDefaults);
  const userTouchedLayersRef = useRef(false);
  const initialLayerKey = JSON.stringify(initialLayers || null);

  const facilityCountsByUf = useMemo(() => {
    const totals = new Map();
    for (const point of facilities) {
      const raw = String(point.uf || '').toUpperCase();
      const code = /^\d{2}$/.test(raw) ? raw : UF_CODE_BY_SIGLA[raw];
      if (code) totals.set(code, (totals.get(code) || 0) + 1);
    }
    return totals;
  }, [facilities]);
  const stateFeatures = useMemo(() => {
    const collection = stateMapCollection(statesGeojson, epidemiologyData?.byUf);
    return {
      ...collection,
      features: collection.features.map(feature => ({
        ...feature,
        properties: { ...feature.properties, facilityCount: facilityCountsByUf.get(feature.properties.code) || 0, hasFacilityData: facilityCountsByUf.has(feature.properties.code) }
      }))
    };
  }, [statesGeojson, epidemiologyData?.byUf, facilityCountsByUf]);
  const municipalityFeatures = useMemo(() => municipalityMapCollection(municipalities, epidemiologyData?.byMunicipality), [municipalities, epidemiologyData?.byMunicipality]);
  const facilitiesGeojson = useMemo(() => facilityPointCollection(facilities), [facilities]);
  const tourismGeojson = useMemo(() => touristPointCollection(TOURIST_ATTRACTIONS), []);
  const maxStateCount = useMemo(() => Math.max(1, ...[...(epidemiologyData?.byUf?.values?.() || [])]), [epidemiologyData?.byUf]);
  const maxMunicipalityCount = useMemo(() => Math.max(1, ...[...(epidemiologyData?.byMunicipality?.values?.() || [])]), [epidemiologyData?.byMunicipality]);
  const hasEpidemiology = Boolean(epidemiologyData && (epidemiologyData.byUf?.size || epidemiologyData.byMunicipality?.size));
  const municipalityCount = municipalities?.features?.length || 0;

  const latestRef = useRef(null);
  latestRef.current = {
    mode, layers, selectedState, facilities, stateFeatures, municipalityFeatures, onSelectPoint, onViewChange,
    hasEpidemiology, municipalityCount, maxStateCount, maxMunicipalityCount, levelIndex
  };

  // ---------- tema ----------
  useEffect(() => {
    const observer = new MutationObserver(() => setTheme(isDarkTheme() ? 'dark' : 'light'));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setLayers(current => asInitialLayers(initialLayers ? JSON.parse(initialLayerKey) : null, { ...layerDefaults, ...current }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialLayerKey, layerDefaults]);
  useEffect(() => {
    if (userTouchedLayersRef.current || initialLayers) return;
    setLayers(current => ({ ...current, healthFacilities: facilities.length > 0, epidemiology: hasEpidemiology }));
  }, [facilities.length, hasEpidemiology, initialLayers]);
  useEffect(() => { onLayersChange?.(layers); }, [layers, onLayersChange]);

  // ---------- órbita / tour ----------
  const stopOrbit = useCallback(() => {
    if (orbitRef.current.frame) window.cancelAnimationFrame(orbitRef.current.frame);
    orbitRef.current.frame = 0;
    setOrbiting(false);
  }, []);

  const startOrbit = useCallback((degPerSec = 5) => {
    const map = mapRef.current;
    if (!map || prefersReducedMotion()) return;
    stopOrbit();
    const start = performance.now();
    const startBearing = map.getBearing();
    let last = start;
    const step = now => {
      if (!mapRef.current) return;
      // Fora da tela ou aba oculta: pausa o desenho, mantém o relógio.
      if (visibleRef.current && !document.hidden && now - last >= 16) {
        map.setBearing(orbitBearing(startBearing, now - start, degPerSec));
        last = now;
      }
      orbitRef.current.frame = window.requestAnimationFrame(step);
    };
    orbitRef.current.frame = window.requestAnimationFrame(step);
    setOrbiting(true);
  }, [stopOrbit]);

  const interruptTour = useCallback(() => {
    const tour = tourRef.current;
    tour.token += 1;
    tour.playing = false;
    window.clearTimeout(tour.timer);
    stopOrbit();
    setTourPlaying(false);
  }, [stopOrbit]);

  const goToAttraction = useCallback((index, { playing } = {}) => {
    const map = mapRef.current;
    const point = TOURIST_ATTRACTIONS[index];
    if (!map || !point) return;
    const tour = tourRef.current;
    const token = ++tour.token;
    window.clearTimeout(tour.timer);
    stopOrbit();
    const reduced = prefersReducedMotion();
    if (typeof playing === 'boolean') tour.playing = playing && !reduced;
    tour.index = index;
    setTourIndex(index);
    setTourPlaying(tour.playing);
    setDrawerOpen(false);
    map.once('moveend', () => {
      if (tour.token !== token) return;
      if (!reduced) startOrbit(5);
      if (tour.playing) tour.timer = window.setTimeout(() => { if (tour.token === token) goToAttraction(tourStep(index, TOURIST_ATTRACTIONS.length), { playing: true }); }, reduced ? 6000 : 9500);
    });
    const camera = attractionCamera(point, map.getBearing(), reduced);
    if (reduced) map.jumpTo(camera); else map.flyTo(camera);
  }, [startOrbit, stopOrbit]);

  const exitTour = useCallback(() => {
    interruptTour();
    tourRef.current.index = null;
    setTourIndex(null);
  }, [interruptTour]);

  const toggleTourPlay = useCallback(() => {
    const tour = tourRef.current;
    if (tour.playing) { interruptTour(); return; }
    goToAttraction(tour.index ?? 0, { playing: true });
  }, [goToAttraction, interruptTour]);

  // Preferência de movimento pode mudar durante a sessão; interrompe órbita e tour ativos.
  useEffect(() => {
    const applyMotionPreference = () => {
      if (!prefersReducedMotion()) return;
      interruptTour();
      mapRef.current?.stop();
    };
    applyMotionPreference();
    const observer = new MutationObserver(applyMotionPreference);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-reduce-motion'] });
    return () => observer.disconnect();
  }, [interruptTour]);

  // ---------- criação do mapa (uma vez) ----------
  useEffect(() => {
    let canceled = false;
    failureReportedRef.current = false;
    everReadyRef.current = false;
    setReady(false);
    setLoadError('');
    let timeoutId;
    let resizeObserver = null;
    let intersectionObserver = null;
    let resizeFrame = 0;
    let hoverFrame = 0;
    const fail = (message, error) => {
      if (canceled || failureReportedRef.current) return;
      failureReportedRef.current = true;
      setLoadError(message);
      onRenderFailure?.(error || new Error(message));
    };
    (async () => {
      try {
        const loaded = await import('maplibre-gl');
        if (canceled || !containerRef.current) return;
        const maplibre = loaded.default || loaded;
        maplibre.setWorkerUrl(maplibreWorkerUrl);
        maplibreRef.current = maplibre;
        const start = initialView || cameraMemoryRef.current || BRAZIL_VIEW;
        const startLng = Number(start.center_lng);
        const startLat = Number(start.center_lat);
        const initialLevel = QUALITY_LEVELS[latestRef.current.levelIndex];
        const is3d = latestRef.current.mode === '3d';
        const map = new maplibre.Map({
          container: containerRef.current,
          style: isDarkTheme() ? DARK_STYLE : LIGHT_STYLE,
          center: [Number.isFinite(startLng) ? startLng : BRAZIL_VIEW.center_lng, Number.isFinite(startLat) ? startLat : BRAZIL_VIEW.center_lat],
          zoom: Number.isFinite(Number(start.zoom)) ? Number(start.zoom) : BRAZIL_VIEW.zoom,
          bearing: Number(start.bearing) || BRAZIL_VIEW.bearing,
          pitch: is3d ? 58 : 0,
          maxPitch: 80,
          maxZoom: 17,
          minZoom: 1.8,
          canvasContextAttributes: { antialias: initialLevel.antialias },
          pixelRatio: effectivePixelRatio(initialLevel, window.devicePixelRatio),
          attributionControl: false,
          cooperativeGestures: compact,
          renderWorldCopies: false,
          fadeDuration: 150,
          maxTileCacheZoomLevels: 3
        });
        mapRef.current = map;
        if (typeof ResizeObserver !== 'undefined') {
          resizeObserver = new ResizeObserver(() => {
            window.cancelAnimationFrame(resizeFrame);
            resizeFrame = window.requestAnimationFrame(() => { if (!canceled && mapRef.current === map) map.resize(); });
          });
          resizeObserver.observe(containerRef.current);
        }
        if (typeof IntersectionObserver !== 'undefined') {
          intersectionObserver = new IntersectionObserver(([entry]) => { visibleRef.current = Boolean(entry?.isIntersecting); }, { threshold: 0.05 });
          intersectionObserver.observe(containerRef.current);
        }
        map.addControl(new maplibre.NavigationControl({ showCompass: true, visualizePitch: true }), 'top-right');
        map.addControl(new maplibre.GeolocateControl({ positionOptions: { enableHighAccuracy: false }, trackUserLocation: false, showUserLocation: true }), 'top-right');
        map.addControl(new maplibre.AttributionControl({ compact: true, customAttribution: 'Malhas territoriais: IBGE · Pontos turísticos: © colaboradores do OpenStreetMap, ODbL 1.0' }), 'bottom-right');

        const installScene = () => {
          baseLayerIdsRef.current = map.getStyle().layers.map(layer => layer.id);
          appliedRef.current = {};
          modelKeyRef.current = '';
          addSources(map);
          addLayers(map, isDarkTheme());
          map.resize();
        };
        map.once('load', () => {
          if (canceled) return;
          try {
            installScene();
            everReadyRef.current = true;
            setReady(true);
            setSceneEpoch(value => value + 1);
            window.clearTimeout(timeoutId);
          } catch (error) {
            fail(error?.message || 'Não foi possível iniciar as camadas geográficas.', error);
          }
        });
        // Troca de tema: mesmo mapa, novo estilo (sem recriar o contexto WebGL).
        map.on('style.load', () => {
          if (canceled || !everReadyRef.current || map.getSource('br-states')) return;
          try { installScene(); setSceneEpoch(value => value + 1); } catch (error) { console.warn('Falha ao reaplicar a cena 3D', error); }
        });
        map.on('error', event => {
          if (canceled) return;
          if (event?.sourceId === 'dem' || event?.sourceId === 'dem-hillshade') {
            if (!terrainFailedRef.current) {
              terrainFailedRef.current = true;
              setTerrainUnavailable(true);
              try { map.setTerrain(null); } catch { /* o estilo pode estar em atualização */ }
              setVisibility(map, 'terrain-hillshade', false);
            }
            return;
          }
          if (OVERLAY_SOURCES.includes(event?.sourceId)) return; // satélite não derruba o mapa
          if (!everReadyRef.current && !map.isStyleLoaded() && event?.error) fail('O serviço cartográfico não respondeu. A visão alternativa 2D será carregada.');
        });
        map.on('moveend', () => {
          const center = map.getCenter();
          const view = { center_lat: center.lat, center_lng: center.lng, zoom: map.getZoom(), bearing: map.getBearing() };
          cameraMemoryRef.current = view;
          latestRef.current?.onViewChange?.(view);
        });

        // Governador de desempenho: mede FPS só durante o movimento da câmera.
        let movingSince = 0;
        let frames = 0;
        map.on('movestart', () => { movingSince = performance.now(); frames = 0; });
        map.on('render', () => { if (movingSince) frames += 1; });
        map.on('moveend', () => {
          if (!movingSince) return;
          const elapsed = performance.now() - movingSince;
          const sampleFrames = frames;
          movingSince = 0;
          if (elapsed < 900 || !visibleRef.current || document.hidden) return;
          const next = governorRef.current.sample((sampleFrames / elapsed) * 1000, latestRef.current.levelIndex);
          if (next > latestRef.current.levelIndex) setAutoQuality(current => Math.max(current, next));
        });

        // Qualquer gesto do usuário interrompe órbita e tour.
        for (const type of ['mousedown', 'touchstart', 'wheel']) map.on(type, () => {
          if (orbitRef.current.frame || tourRef.current.playing || tourRef.current.index !== null) interruptTour();
        });

        const onHover = event => {
          if (hoverFrame || map.isMoving()) return;
          hoverFrame = window.requestAnimationFrame(() => {
            hoverFrame = 0;
            if (canceled || mapRef.current !== map) return;
            const ids = ['tourism-3d', 'tourism-point', 'christ-redentor-point', 'health-point', 'state-fill', 'state-extrusion', 'municipality-fill', 'municipality-extrusion']
              .filter(id => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none');
            map.getCanvas().style.cursor = ids.length && map.queryRenderedFeatures(event.point, { layers: ids }).length ? 'pointer' : '';
          });
        };
        map.on('mousemove', onHover);

        timeoutId = window.setTimeout(() => {
          if (!canceled && !map.loaded() && !everReadyRef.current) fail('O mapa base excedeu o tempo de carregamento. A visão alternativa 2D será carregada.');
        }, 18000);
      } catch (error) {
        fail(error?.message || 'MapLibre GL/WebGL não está disponível neste navegador.', error);
      }
    })();
    return () => {
      canceled = true;
      window.clearTimeout(timeoutId);
      window.clearTimeout(tourRef.current.timer);
      window.cancelAnimationFrame(orbitRef.current.frame);
      window.cancelAnimationFrame(hoverFrame);
      window.cancelAnimationFrame(resizeFrame);
      orbitRef.current.frame = 0;
      resizeObserver?.disconnect();
      intersectionObserver?.disconnect();
      mapRef.current?.remove();
      mapRef.current = null;
      maplibreRef.current = null;
    };
    // O mapa é criado uma única vez; latestRef carrega o estado mais recente.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Tema: troca o estilo base e reinstala a cena (evento style.load acima).
  const firstThemeRef = useRef(true);
  useEffect(() => {
    if (firstThemeRef.current) { firstThemeRef.current = false; return; }
    const map = mapRef.current;
    if (!map || !everReadyRef.current) return;
    setSceneEpoch(0);
    map.setStyle(dark ? DARK_STYLE : LIGHT_STYLE, { diff: false });
  }, [dark]);

  // ---------- cena imersiva: projeção, relevo, céu, luz, qualidade ----------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !sceneEpoch) return;
    const applied = appliedRef.current;
    const change = (key, value, fn) => {
      const signature = JSON.stringify(value);
      if (applied[key] === signature) return;
      applied[key] = signature;
      try { fn(); } catch (error) { console.warn(`Cena 3D: falha ao aplicar ${key}`, error); }
    };
    change('projection', threeD, () => map.setProjection({ type: threeD ? 'globe' : 'mercator' }));
    change('pixelRatio', level.id, () => map.setPixelRatio(effectivePixelRatio(level, window.devicePixelRatio)));
    change('terrain', [threeD && level.terrain && !terrainUnavailable, exaggeration], () => {
      if (threeD && level.terrain && !terrainUnavailable) map.setTerrain({ source: 'dem', exaggeration: clampExaggeration(exaggeration) });
      else map.setTerrain(null);
    });
    change('hillshade', threeD && level.hillshade && !satellite && !terrainUnavailable, () => setVisibility(map, 'terrain-hillshade', threeD && level.hillshade && !satellite && !terrainUnavailable));
    change('sky', [threeD, dark], () => map.setSky(skySpec(dark)));
    change('light', [sun, dark], () => map.setLight(lightSpec(sun, dark)));
    change('buildings', threeD && level.buildings, () => setVisibility(map, 'immersive-buildings', threeD && level.buildings));
    change('maxPitch', threeD, () => map.setMaxPitch(threeD ? 80 : 0));
    change('minZoom', threeD, () => map.setMinZoom(threeD ? 1.8 : 2.2));
    change('satellite', satellite, () => {
      setVisibility(map, 'satellite', satellite);
      for (const id of baseLayerIdsRef.current) {
        const layer = map.getLayer(id);
        if (layer && ['background', 'fill', 'line'].includes(layer.type)) setVisibility(map, id, !satellite);
      }
    });
  }, [sceneEpoch, threeD, level, exaggeration, sun, dark, satellite, terrainUnavailable]);

  // Pitch conforme o modo.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !sceneEpoch) return;
    map.easeTo({ pitch: threeD ? Math.max(map.getPitch(), 58) : 0, bearing: threeD ? map.getBearing() : 0, duration: prefersReducedMotion() ? 0 : 420 });
    if (!threeD) exitTour();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threeD, sceneEpoch]);

  // ---------- dados ----------
  useEffect(() => {
    const map = mapRef.current;
    if (map && sceneEpoch) map.getSource('br-states')?.setData(stateFeatures);
  }, [stateFeatures, sceneEpoch]);
  useEffect(() => {
    const map = mapRef.current;
    if (map && sceneEpoch) map.getSource('br-municipalities')?.setData(municipalityFeatures);
  }, [municipalityFeatures, sceneEpoch]);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !sceneEpoch) return;
    map.getSource('health-points')?.setData(facilitiesGeojson);
    map.getSource('health-density-points')?.setData(facilitiesGeojson);
    map.getSource('tourism-points')?.setData(tourismGeojson);
  }, [facilitiesGeojson, tourismGeojson, sceneEpoch]);

  useEffect(() => {
    const map = mapRef.current;
    const maplibre = maplibreRef.current;
    if (!map || !sceneEpoch || !maplibre || !hasEpidemiology) return;
    const affected = stateFeatures.features.filter(feature => feature.properties?.hasData);
    if (!affected.length) return;
    const bounds = new maplibre.LngLatBounds();
    for (const feature of affected) {
      const extent = geometryBounds(feature.geometry);
      if (extent) { bounds.extend(extent[0]); bounds.extend(extent[1]); }
    }
    if (!bounds.isEmpty()) map.fitBounds(bounds, { padding: { top: 88, bottom: 72, left: 64, right: 64 }, maxZoom: affected.length === 1 ? 5.8 : 4.8, duration: prefersReducedMotion() ? 0 : 760 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stateFeatures, sceneEpoch, hasEpidemiology]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !sceneEpoch || !initialView) return;
    const centerLng = Number(initialView.center_lng);
    const centerLat = Number(initialView.center_lat);
    map.jumpTo({
      center: [Number.isFinite(centerLng) ? centerLng : BRAZIL_VIEW.center_lng, Number.isFinite(centerLat) ? centerLat : BRAZIL_VIEW.center_lat],
      zoom: Number.isFinite(Number(initialView.zoom)) ? Number(initialView.zoom) : BRAZIL_VIEW.zoom,
      bearing: Number(initialView.bearing) || BRAZIL_VIEW.bearing
    });
  }, [initialView?.center_lat, initialView?.center_lng, initialView?.zoom, initialView?.bearing, sceneEpoch]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !sceneEpoch || !map.getLayer('health-point')) return;
    const selectedId = selectedPointId ? String(selectedPointId) : '';
    map.setPaintProperty('health-point', 'circle-color', ['case', ['==', ['get', 'id'], selectedId], '#ef9140', '#087c9e']);
    map.setPaintProperty('health-point', 'circle-radius', ['case', ['==', ['get', 'id'], selectedId], 8, 5.5]);
    if (!selectedId) return;
    const selected = facilities.find(point => String(point.id) === selectedId);
    if (selected) map.flyTo({ center: [selected.lng, selected.lat], zoom: Math.max(10, map.getZoom()), duration: prefersReducedMotion() ? 0 : 560 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPointId, facilities, sceneEpoch]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !sceneEpoch) return;
    syncLayers(map, { threeD, layers, selectedState, municipalitiesLoaded: municipalityCount > 0, hasEpidemiology, level });
    const paint = (id, max) => {
      const layer = map.getLayer(id);
      if (!layer) return;
      const extrusion = layer.type === 'fill-extrusion';
      map.setPaintProperty(id, extrusion ? 'fill-extrusion-color' : 'fill-color', countColorExpression(max));
      if (extrusion) map.setPaintProperty(id, 'fill-extrusion-height', countHeightExpression(max));
    };
    const epiOn = layers.epidemiology && hasEpidemiology;
    for (const [id, max] of [['state-fill', maxStateCount], ['state-extrusion', maxStateCount], ['municipality-fill', maxMunicipalityCount], ['municipality-extrusion', maxMunicipalityCount]]) {
      if (epiOn) paint(id, max);
      else if (id.endsWith('fill')) map.setPaintProperty(id, 'fill-color', id.startsWith('state') ? '#54a7b8' : '#4b9cad');
    }
    for (const id of ['state-fill', 'municipality-fill']) if (map.getLayer(id)) map.setPaintProperty(id, 'fill-opacity', epiOn ? 0.82 : id.startsWith('state') ? 0.22 : 0.26);
    if (map.getLayer('health-density')) map.setPaintProperty('health-density', 'heatmap-opacity', threeD ? 0.5 : 0.72);
    if (map.getLayer('state-selection')) map.setFilter('state-selection', ['==', ['get', 'code'], selectedState || '']);
    if (map.getLayer('municipality-selection')) map.setFilter('municipality-selection', ['==', ['get', 'code'], selectedTerritory?.level === 'municipality' ? selectedTerritory.code : '']);
  }, [threeD, layers, selectedState, selectedTerritory, municipalityCount, hasEpidemiology, maxStateCount, maxMunicipalityCount, level, sceneEpoch]);

  // ---------- modelos 3D dos atrativos (só o que está na tela, só quando muda) ----------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !sceneEpoch || !threeD || (!layers.tourism && !layers.christRedeemer)) {
      if (map && sceneEpoch) map.getSource('tourism-models')?.setData(EMPTY_COLLECTION);
      modelKeyRef.current = '';
      return undefined;
    }
    const update = () => {
      const source = map.getSource('tourism-models');
      if (!source) return;
      const zoom = quantizeZoom(map.getZoom());
      const bounds = map.getBounds();
      const wanted = TOURIST_ATTRACTIONS.filter(point => (point.id === CHRIST_REDEEMER_ID ? layers.christRedeemer : layers.tourism));
      const visible = pointsInView(wanted, { west: bounds.getWest(), east: bounds.getEast(), south: bounds.getSouth(), north: bounds.getNorth() }, { zoom });
      const context = { selectedState, layers, hasEpidemiology, municipalityCount, municipalityFeatures, stateFeatures, maxStateCount, maxMunicipalityCount };
      const grounds = visible.map(point => Math.round(touristGroundHeight(point, context)));
      const key = `${zoom}|${visible.map((point, index) => `${point.id}:${grounds[index]}`).join(',')}`;
      if (key === modelKeyRef.current) return;
      modelKeyRef.current = key;
      const groundById = new Map(visible.map((point, index) => [point.id, grounds[index]]));
      source.setData(touristModelCollection(visible, { zoom, colors: CATEGORY_COLORS, groundOf: point => groundById.get(point.id) || 0 }));
    };
    update();
    map.on('moveend', update);
    return () => map.off('moveend', update);
  }, [sceneEpoch, threeD, layers, selectedState, hasEpidemiology, municipalityCount, stateFeatures, municipalityFeatures, maxStateCount, maxMunicipalityCount]);

  // ---------- seleção de UF / cliques ----------
  const selectState = useCallback(async (feature, map) => {
    const code = feature?.properties?.code || stateCodeFromFeature(feature);
    const state = ufByCode(code);
    if (!state) return;
    const selected = { level: 'state', code, uf: state.sigla, name: areaName(feature, 'state'), records: feature.properties?.records || 0, hasData: Boolean(feature.properties?.hasData) };
    setSelectedState(code);
    const selectedWithFacilities = { ...selected, facilityCount: feature.properties?.facilityCount || 0, hasFacilityData: Boolean(feature.properties?.hasFacilityData) };
    setSelectedTerritory(selectedWithFacilities);
    onTerritorySelect?.(selectedWithFacilities);
    setMunicipalities(null);
    setMunicipalityStatus({ loading: true, error: '' });
    const sequence = ++requestSequenceRef.current;
    const bounds = geometryBounds(feature.geometry);
    if (bounds) map.fitBounds(bounds, { padding: { top: 72, bottom: 52, left: 52, right: 52 }, maxZoom: 7.2, duration: prefersReducedMotion() ? 0 : 720 });
    try {
      const collection = await getGeoStateMunicipalities(code);
      if (sequence !== requestSequenceRef.current) return;
      if (collection?.type !== 'FeatureCollection' || !Array.isArray(collection.features)) throw new Error('A malha municipal desta UF não está disponível.');
      setMunicipalities(collection);
      setMunicipalityStatus({ loading: false, error: '' });
    } catch (error) {
      if (sequence !== requestSequenceRef.current) return;
      setMunicipalityStatus({ loading: false, error: error.message || 'Não foi possível carregar os limites municipais.' });
    }
  }, [onTerritorySelect]);

  const returnToBrazil = useCallback(() => {
    requestSequenceRef.current += 1;
    exitTour();
    setSelectedState(null);
    setSelectedTerritory(null);
    onTerritorySelect?.(null);
    setMunicipalities(null);
    setMunicipalityStatus({ loading: false, error: '' });
    mapRef.current?.flyTo({ center: [BRAZIL_VIEW.center_lng, BRAZIL_VIEW.center_lat], zoom: BRAZIL_VIEW.zoom, bearing: BRAZIL_VIEW.bearing, pitch: threeD ? 58 : 0, duration: prefersReducedMotion() ? 0 : 900 });
  }, [threeD, exitTour, onTerritorySelect]);

  useEffect(() => {
    const map = mapRef.current;
    const maplibre = maplibreRef.current;
    if (!map || !sceneEpoch || !maplibre) return undefined;
    const visibleIds = ids => ids.filter(id => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none');
    const onClick = event => {
      const hits = map.queryRenderedFeatures(event.point, {
        layers: visibleIds(['health-point', 'health-clusters', 'health-cluster-count', 'tourism-3d', 'tourism-point', 'christ-redentor-point', 'christ-redentor-label',
          'municipality-extrusion', 'municipality-fill', 'state-extrusion', 'state-fill'])
      });
      const cluster = hits.find(feature => feature.layer.id === 'health-clusters' || feature.layer.id === 'health-cluster-count');
      if (cluster?.properties?.cluster_id !== undefined) {
        map.getSource('health-points')?.getClusterExpansionZoom(cluster.properties.cluster_id).then(zoom => {
          if (Number.isFinite(zoom)) map.easeTo({ center: cluster.geometry.coordinates, zoom: zoom + 0.2, duration: 420 });
        }).catch(() => {});
        return;
      }
      const point = hits.find(feature => ['health-point', 'tourism-point', 'tourism-3d', 'christ-redentor-point', 'christ-redentor-label'].includes(feature.layer.id));
      if (point) {
        const tourist = ATTRACTION_BY_ID.get(point.properties.id);
        if (point.layer.id === 'health-point') latestRef.current.onSelectPoint?.(String(point.properties.id));
        const index = tourist ? TOURIST_ATTRACTIONS.indexOf(tourist) : -1;
        const props = tourist
          ? { ...tourist, modelTitle: touristModelSummary(tourist.id) }
          : { ...point.properties, facilityCode: point.layer.id === 'health-point' ? safeText(point.properties.id) : '' };
        const popup = new maplibre.Popup({ closeButton: true, closeOnClick: true, maxWidth: '280px' })
          .setLngLat(tourist ? [tourist.lon, tourist.lat] : point.geometry.coordinates)
          .setDOMContent(createPopupNode(maplibre, props, index >= 0 && latestRef.current.mode === '3d' ? { onVisit: () => { popup.remove(); goToAttraction(index, { playing: false }); } } : {}))
          .addTo(map);
        return;
      }
      const municipality = hits.find(feature => feature.layer.id.startsWith('municipality-'));
      if (municipality) {
        const props = municipality.properties || {};
        const selected = { level: 'municipality', code: props.code || municipalityCodeFromFeature(municipality), uf: ufByCode(props.stateCode)?.sigla || '',
          name: areaName(municipality, 'municipality'), records: props.records || 0, hasData: Boolean(props.hasData) };
        setSelectedTerritory(selected);
        onTerritorySelect?.(selected);
        return;
      }
      const stateFeature = hits.find(feature => feature.layer.id.startsWith('state-'));
      if (stateFeature) selectState(stateFeature, map);
    };
    map.on('click', onClick);
    return () => { map.off('click', onClick); };
  }, [sceneEpoch, selectState, goToAttraction, onTerritorySelect]);

  // ---------- câmera ----------
  const setPreset = key => {
    const map = mapRef.current;
    if (!map) return;
    stopOrbit();
    map.easeTo({ pitch: CAMERA_PRESETS[key].pitch, bearing: key === 'top' ? 0 : map.getBearing(), duration: prefersReducedMotion() ? 0 : 700 });
  };
  const toggleOrbit = () => { if (orbiting) stopOrbit(); else startOrbit(6); };

  const toggleLayer = key => {
    userTouchedLayersRef.current = true;
    setLayers(current => ({ ...current, [key]: !current[key] }));
  };
  const layerItems = [
    ['healthFacilities', 'Rede de saúde', facilities.length > 0],
    ['facilityDensity', 'Concentração da rede', facilities.length > 0],
    ['christRedeemer', 'Cristo Redentor · modelo 3D', true],
    ['tourism', 'Atrativos turísticos · 1 por UF', true],
    ['stateBoundaries', 'Limites estaduais', true],
    ['municipalBoundaries', 'Limites municipais', true],
    ['cities', 'Rótulos de UFs e municípios', true],
    ['epidemiology', 'Concentração de registros', hasEpidemiology]
  ];

  const categories = useMemo(() => ['Todos', ...new Set(TOURIST_ATTRACTIONS.map(point => point.category))], []);
  const drawerItems = useMemo(() => TOURIST_ATTRACTIONS
    .map((point, index) => ({ point, index }))
    .filter(({ point }) => categoryFilter === 'Todos' || point.category === categoryFilter), [categoryFilter]);
  const tourPoint = tourIndex === null ? null : TOURIST_ATTRACTIONS[tourIndex];

  const selectedValue = selectedTerritory
    ? selectedTerritory.hasData
      ? `${formatNumber(selectedTerritory.records)} ${unitLabel}`
      : selectedTerritory.level === 'state' && selectedTerritory.hasFacilityData
        ? `${formatNumber(selectedTerritory.facilityCount)} estabelecimentos georreferenciados nesta página`
        : selectedTerritory.level === 'municipality' && facilities.length > 0 && !epidemiologyData
          ? 'A consulta não associa estes pontos a um código municipal.'
          : 'Sem registros disponíveis na página consultada'
    : '';
  const contextPeriod = safeText(context.period || context.referencePeriod || context.competence);

  return <>
    <section className={`brazil-geospatial-map ${compact ? 'brazil-geospatial-map-compact' : ''} ${threeD ? 'is-immersive' : ''}`} aria-label="Exploração geográfica do Brasil">
    <div ref={containerRef} className="brazil-geospatial-canvas" role="application" tabIndex={0}
      aria-roledescription="mapa interativo" aria-label={`Mapa ${threeD ? '3D imersivo' : '2D'} do Brasil. Use também a lista textual de Unidades da Federação disponível abaixo do mapa. Arraste para girar, role para aproximar e use as setas para mover o mapa.`} />
    {!ready && !loadError && <div className="geospatial-loading" role="status"><LoaderCircle size={17} className="geospatial-spinner" /> Carregando mapa, relevo e malhas oficiais…</div>}
    {loadError && <div className="geospatial-error" role="alert"><b>Mapa temporariamente indisponível</b><span>{loadError}</span><small>Os limites estaduais usam a API territorial já conectada à plataforma. A base vetorial externa mantém créditos visíveis quando disponível.</small></div>}
    {terrainUnavailable && <div className="geospatial-terrain-fallback" role="status"><b>Relevo temporariamente indisponível</b><span>A visualização geográfica continua disponível sem a elevação externa. Você pode alternar para o modo 2D nos controles da página.</span></div>}
    {ready && <>
      <div className="geospatial-map-actions">
        {selectedState
          ? <button type="button" onClick={returnToBrazil}><ArrowLeft size={14} /> Brasil</button>
          : <button type="button" onClick={returnToBrazil}><RotateCcw size={14} /> Brasil</button>}
        {threeD && <button type="button" onClick={() => (tourIndex === null ? goToAttraction(0, { playing: true }) : exitTour())} aria-pressed={tourIndex !== null}>
          <Compass size={14} /> {tourIndex === null ? 'Tour 3D' : 'Sair do tour'}</button>}
        <button type="button" onClick={() => setDrawerOpen(open => !open)} aria-expanded={drawerOpen}><ListChecks size={14} /> Atrativos</button>
        {selectedState && <span>{ufByCode(selectedState)?.nome || 'Unidade da Federação'}{municipalityStatus.loading ? ' · carregando municípios…' : ''}</span>}
      </div>
      {drawerOpen && <aside className="geospatial-drawer" aria-label="Pontos turísticos">
        <header><strong><MapPinned size={14} /> {TOURIST_ATTRACTIONS.length} atrativos</strong><button type="button" onClick={() => setDrawerOpen(false)} aria-label="Fechar lista"><X size={14} /></button></header>
        <div className="geospatial-chips" role="group" aria-label="Filtrar por categoria">
          {categories.map(category => <button key={category} type="button" className={categoryFilter === category ? 'active' : ''} aria-pressed={categoryFilter === category} onClick={() => setCategoryFilter(category)}>{category}</button>)}
        </div>
        <ul>
          {drawerItems.map(({ point, index }) => <li key={point.id}>
            <button type="button" onClick={() => (threeD ? goToAttraction(index, { playing: false }) : mapRef.current?.flyTo({ center: [point.lon, point.lat], zoom: 11, duration: 700 }))}>
              <i style={{ background: CATEGORY_COLORS[point.category] }} aria-hidden="true" />
              <span><b>{point.name}</b><small>{point.municipality} · {point.uf}</small></span>
            </button>
          </li>)}
        </ul>
      </aside>}
      {showLayerPanel && <details className="geospatial-layer-panel" open={!compact}>
        <summary><Layers3 size={15} /> Camadas e cena</summary>
        <div className="geospatial-layer-options">
          {layerItems.map(([key, label, available]) => <label key={key} className={!available ? 'is-unavailable' : ''} title={!available && key === 'epidemiology' ? 'Consulte uma base epidemiológica para habilitar esta camada.' : undefined}>
            <input type="checkbox" checked={Boolean(layers[key])} disabled={!available} onChange={() => toggleLayer(key)} />
            <span>{label}</span>
          </label>)}
        </div>
        {threeD && <div className="geospatial-scene">
          <b>Cena imersiva</b>
          <div className="geospatial-presets" role="group" aria-label="Câmera">
            {Object.entries(CAMERA_PRESETS).map(([key, preset]) => <button key={key} type="button" onClick={() => setPreset(key)}>{preset.label}</button>)}
            <button type="button" className={orbiting ? 'active' : ''} aria-pressed={orbiting} onClick={toggleOrbit} disabled={prefersReducedMotion()}><Orbit size={12} /> Órbita</button>
          </div>
          <label className="geospatial-check"><input type="checkbox" checked={satellite} onChange={event => setSatellite(event.target.checked)} /><span>Imagem de satélite</span></label>
          <label className="geospatial-range"><span>Relevo ×{exaggeration.toFixed(1)}</span>
            <input type="range" min="1" max="4" step="0.5" value={exaggeration} disabled={!level.terrain || terrainUnavailable} onChange={event => setExaggeration(Number(event.target.value))} /></label>
          <label className="geospatial-range"><span>Posição do sol</span>
            <input type="range" min="0" max="359" step="5" value={sun} onChange={event => setSun(Number(event.target.value))} /></label>
          <label className="geospatial-select"><span>Qualidade{qualityChoice === 'auto' ? ` · ${level.label}` : ''}</span>
            <select value={qualityChoice} onChange={event => { governorRef.current.reset(); setQualityChoice(event.target.value); }}>
              {QUALITY_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select></label>
        </div>}
      </details>}
      {layers.facilityDensity && facilities.length > 0 && <div className="geospatial-heat-legend" role="group" aria-label="Legenda do mapa de calor">
        <b>{HEATMAP_LEGEND.title}</b>
        <span className="geospatial-heat-scale" style={{ background: heatmapLegendGradient() }} aria-hidden="true" />
        <div className="geospatial-heat-scale-labels"><span>{HEATMAP_LEGEND.low}</span><span>{HEATMAP_LEGEND.high}</span></div>
        <small>{HEATMAP_LEGEND.note}</small>
      </div>}
      {epidemiologyData && <div className="geospatial-analysis-note" role="note">
        <b>Visualização: concentração de registros</b>
        <span>Contagens desta página, sem denominador populacional; não representam taxa nem risco.</span>
        <span>Taxa e classificação de risco indisponíveis: a consulta não fornece denominador ou método validado.</span>
      </div>}
      {tourPoint && <div className="geospatial-tour" role="region" aria-label="Tour pelos atrativos" aria-live="polite">
        <div className="geospatial-tour-info">
          <small style={{ color: CATEGORY_COLORS[tourPoint.category] }}>{tourPoint.category.toUpperCase()} · {tourPoint.municipality}, {tourPoint.uf} · {tourIndex + 1}/{TOURIST_ATTRACTIONS.length}</small>
          <strong>{tourPoint.name}</strong>
          <span>{touristModelSummary(tourPoint.id)}</span>
        </div>
        <div className="geospatial-tour-controls">
          <button type="button" onClick={() => goToAttraction(tourStep(tourIndex, TOURIST_ATTRACTIONS.length, -1), { playing: tourPlaying })} aria-label="Atrativo anterior"><SkipBack size={15} /></button>
          <button type="button" className="primary" onClick={toggleTourPlay} aria-label={tourPlaying ? 'Pausar tour' : 'Retomar tour automático'} disabled={prefersReducedMotion()} title={prefersReducedMotion() ? 'Tour automático desativado pela preferência de movimento reduzido.' : undefined}>{tourPlaying ? <Pause size={15} /> : <Play size={15} />}</button>
          <button type="button" onClick={() => goToAttraction(tourStep(tourIndex, TOURIST_ATTRACTIONS.length, 1), { playing: tourPlaying })} aria-label="Próximo atrativo"><SkipForward size={15} /></button>
          <button type="button" onClick={exitTour} aria-label="Encerrar tour"><X size={15} /></button>
        </div>
      </div>}
      {selectedTerritory && <aside className="geospatial-selection" role="status">
        <button type="button" className="geospatial-selection-close" onClick={() => setSelectedTerritory(null)} aria-label="Fechar detalhes do território">×</button>
        <small>{selectedTerritory.level === 'state' ? 'UNIDADE DA FEDERAÇÃO' : 'MUNICÍPIO'}{selectedTerritory.uf ? ` · ${selectedTerritory.uf}` : ''}</small>
        <strong>{selectedTerritory.name}</strong>
        <span>{selectedValue}</span>
        {contextPeriod && <small>Referência: {contextPeriod}</small>}
        {municipalityStatus.error && selectedTerritory.level === 'state' && <span className="geospatial-selection-error">{municipalityStatus.error}</span>}
      </aside>}
    </>}
    {municipalityStatus.loading && ready && <div className="geospatial-map-status" role="status"><LoaderCircle size={14} className="geospatial-spinner" /> Carregando limites do IBGE…</div>}

    <div className="geospatial-map-provenance">Malhas: IBGE · Base: OpenFreeMap / OpenMapTiles / OSM · Relevo: Terrarium (AWS) · 27 atrativos turísticos (26 estados + DF; OSM/ODbL), modelos 3D simbólicos; não é inventário completo nem dado do SUS.</div>
    </section>
    <details className="geospatial-text-alternative">
      <summary>Explorar o mapa por lista textual</summary>
      <p>Use esta alternativa para selecionar uma Unidade da Federação sem depender de gestos no mapa. Os municípios serão consultados na fonte territorial conectada, quando disponíveis.</p>
      <label htmlFor="geospatial-state-select">Unidade da Federação</label>
      <select id="geospatial-state-select" value={selectedState || ''} onChange={event => {
        const feature = stateFeatures.features.find(item => String(item.properties.code) === event.target.value);
        if (feature && mapRef.current) selectState(feature, mapRef.current);
        else if (!event.target.value) returnToBrazil();
      }}>
        <option value="">Brasil inteiro</option>
        {UF_TABLE.map(state => <option key={state.code} value={state.code}>{state.nome}</option>)}
      </select>
      {selectedState && <>
        <label htmlFor="geospatial-municipality-select">Município</label>
        <select id="geospatial-municipality-select" value={selectedTerritory?.level === 'municipality' ? selectedTerritory.code : ''} disabled={municipalityStatus.loading || municipalityFeatures.features.length === 0} onChange={event => {
          const feature = municipalityFeatures.features.find(item => String(item.properties.code) === event.target.value);
          if (!event.target.value) {
            const stateFeature = stateFeatures.features.find(item => String(item.properties.code) === String(selectedState));
            if (stateFeature) setSelectedTerritory({ level: 'state', code: selectedState, uf: ufByCode(selectedState)?.sigla || '', name: areaName(stateFeature, 'state'), records: stateFeature.properties.records || 0, hasData: Boolean(stateFeature.properties.hasData), facilityCount: stateFeature.properties.facilityCount || 0, hasFacilityData: Boolean(stateFeature.properties.hasFacilityData) });
            return;
          }
          if (!feature) return;
          const properties = feature.properties || {};
          setSelectedTerritory({ level: 'municipality', code: properties.code, uf: ufByCode(properties.stateCode)?.sigla || '', name: areaName(feature, 'municipality'), records: properties.records || 0, hasData: Boolean(properties.hasData) });
          const bounds = geometryBounds(feature.geometry);
          if (bounds) mapRef.current?.fitBounds(bounds, { padding: { top: 72, bottom: 52, left: 52, right: 52 }, maxZoom: 10, duration: prefersReducedMotion() ? 0 : 600 });
        }}>
          <option value="">Todos os municípios da UF</option>
          {municipalityFeatures.features.map(feature => <option key={feature.properties.code} value={feature.properties.code}>{feature.properties.name}</option>)}
        </select>
        {municipalityStatus.loading && <p role="status">Carregando municípios oficiais do IBGE…</p>}
        {municipalityStatus.error && <p role="alert">{municipalityStatus.error}</p>}
      </>}
      {selectedTerritory && <p className="geospatial-text-selection" aria-live="polite">Área selecionada: <strong>{selectedTerritory.name}</strong>. {selectedValue}</p>}
    </details>
  </>;
}