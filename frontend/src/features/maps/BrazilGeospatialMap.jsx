import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Layers3, LoaderCircle, MousePointer2, RotateCcw } from 'lucide-react';
import { getGeoStateMunicipalities } from '../../api.js';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { formatNumber } from '../../lib/data.js';
import { UF_CODE_BY_SIGLA, municipalityCodeFromFeature, stateCodeFromFeature, ufByCode } from '../../geo3d/territories.js';
import { facilityPointCollection, geometryBounds, municipalityMapCollection, stateMapCollection, touristPointCollection } from './mapGeoData.js';
import { TOURIST_ATTRACTIONS } from './touristAttractions.js';
import { HEATMAP_LEGEND, heatmapLegendGradient, heatmapColorExpression } from './heatmapScale.js';
import { CHRIST_REDEEMER_ID, touristModelCollection } from './tourist3d.js';
import 'maplibre-gl/dist/maplibre-gl.css';
import './BrazilGeospatialMap.css';

const LIGHT_STYLE = 'https://tiles.openfreemap.org/styles/positron';
const DARK_STYLE = 'https://tiles.openfreemap.org/styles/dark';
const BRAZIL_VIEW = { center_lat: -14.2, center_lng: -51.9, zoom: 3.15, bearing: -5 };
const EMPTY_COLLECTION = { type: 'FeatureCollection', features: [] };
const CHRIST_REDEEMER = TOURIST_ATTRACTIONS.find(point => point.id === CHRIST_REDEEMER_ID);
const GENERAL_TOURIST_ATTRACTIONS = TOURIST_ATTRACTIONS.filter(point => point.id !== CHRIST_REDEEMER_ID);
const CATEGORY_COLORS = {
  Natureza: '#16846c', História: '#bd7a32', Cultura: '#7253af',
  Museu: '#167d9a', Praia: '#147cae', Arquitetura: '#b34d72'
};

function isDarkTheme() {
  return typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark';
}

function safeText(value, fallback = '') {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function normalizedPlaceName(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLocaleLowerCase('pt-BR');
}

function areaName(feature, level) {
  const properties = feature?.properties || {};
  if (level === 'state') return ufByCode(properties.code || stateCodeFromFeature(feature))?.nome || safeText(properties.name, 'Unidade da Federação');
  return safeText(properties.name, 'Município');
}

function categoryExpression() {
  return ['match', ['get', 'category'],
    'Natureza', CATEGORY_COLORS.Natureza,
    'História', CATEGORY_COLORS.História,
    'Cultura', CATEGORY_COLORS.Cultura,
    'Museu', CATEGORY_COLORS.Museu,
    'Praia', CATEGORY_COLORS.Praia,
    'Arquitetura', CATEGORY_COLORS.Arquitetura,
    '#7253af'
  ];
}

function touristGroundHeight(point, context) {
  const {
    selectedState, layers, hasEpidemiology, municipalityCount,
    municipalityFeatures, stateFeatures, maxStateCount, maxMunicipalityCount
  } = context;
  const code = String(UF_CODE_BY_SIGLA[point.uf] || '');
  if (selectedState && code !== String(selectedState)) return 0;

  const boundariesVisible = selectedState ? layers.municipalBoundaries : layers.stateBoundaries;
  const epiOn = layers.epidemiology && hasEpidemiology;
  if (!epiOn) {
    const hasUnderlyingExtrusion = boundariesVisible && (!selectedState || municipalityCount > 0);
    return hasUnderlyingExtrusion ? (selectedState ? 10000 : 26000) : 0;
  }

  const area = selectedState
    ? municipalityFeatures.features.find(feature =>
        String(feature.properties.stateCode || '') === code
        && normalizedPlaceName(areaName(feature, 'municipality')) === normalizedPlaceName(point.municipality)
      )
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
    ['step', ['get', 'records'], '#d5edf0', a, '#9ed8dd', b, '#50aebc', c, '#116d83']
  ];
}

function countHeightExpression(maxValue) {
  return ['case', ['==', ['get', 'hasData'], false], 9000,
    ['interpolate', ['linear'], ['get', 'records'], 0, 9000, Math.max(1, maxValue), 95000]
  ];
}

function addSources(map) {
  map.addSource('br-states', { type: 'geojson', data: EMPTY_COLLECTION, promoteId: 'code' });
  map.addSource('br-municipalities', { type: 'geojson', data: EMPTY_COLLECTION, promoteId: 'code' });
  map.addSource('health-points', { type: 'geojson', data: EMPTY_COLLECTION, cluster: true, clusterMaxZoom: 9, clusterRadius: 48 });
  map.addSource('health-density-points', { type: 'geojson', data: EMPTY_COLLECTION });
  map.addSource('tourism-points', { type: 'geojson', data: EMPTY_COLLECTION });
  map.addSource('tourism-models', { type: 'geojson', data: EMPTY_COLLECTION, tolerance: 0 });
  map.addSource('christ-redentor-models', { type: 'geojson', data: EMPTY_COLLECTION, tolerance: 0 });
}

function addLayer(map, layer, belowLabels = false) {
  if (map.getLayer(layer.id)) return;
  const label = belowLabels ? map.getStyle()?.layers?.find(candidate => candidate.type === 'symbol')?.id : undefined;
  map.addLayer(layer, label);
}

function addLayers(map) {
  const lineColor = isDarkTheme() ? '#b9d5df' : '#ffffff';
  addLayer(map, {
    id: 'state-fill-2d', type: 'fill', source: 'br-states',
    paint: { 'fill-color': '#54a7b8', 'fill-opacity': 0.28 }
  }, true);
  addLayer(map, {
    id: 'state-extrusion-3d', type: 'fill-extrusion', source: 'br-states',
    paint: {
      'fill-extrusion-color': '#4b9cad',
      'fill-extrusion-height': 26000,
      'fill-extrusion-base': 0,
      'fill-extrusion-opacity': 0.93,
      'fill-extrusion-vertical-gradient': true
    }
  }, true);
  addLayer(map, {
    id: 'state-lines', type: 'line', source: 'br-states',
    paint: { 'line-color': lineColor, 'line-width': 1.3, 'line-opacity': 0.95 }
  }, true);
  addLayer(map, {
    id: 'state-selection', type: 'line', source: 'br-states',
    filter: ['==', ['get', 'code'], ''],
    paint: { 'line-color': '#38d4df', 'line-width': 3.2, 'line-opacity': 1 }
  }, true);
  addLayer(map, {
    id: 'epi-fill-2d', type: 'fill', source: 'br-states',
    paint: { 'fill-color': countColorExpression(1), 'fill-opacity': 0.82 }
  }, true);
  addLayer(map, {
    id: 'epi-extrusion-3d', type: 'fill-extrusion', source: 'br-states',
    paint: {
      'fill-extrusion-color': countColorExpression(1),
      'fill-extrusion-height': countHeightExpression(1),
      'fill-extrusion-base': 0,
      'fill-extrusion-opacity': 0.94,
      'fill-extrusion-vertical-gradient': true
    }
  }, true);
  addLayer(map, {
    id: 'municipality-fill-2d', type: 'fill', source: 'br-municipalities',
    paint: { 'fill-color': '#4b9cad', 'fill-opacity': 0.3 }
  }, true);
  addLayer(map, {
    id: 'municipality-extrusion-3d', type: 'fill-extrusion', source: 'br-municipalities',
    paint: {
      'fill-extrusion-color': '#4b9cad',
      'fill-extrusion-height': 10000,
      'fill-extrusion-base': 0,
      'fill-extrusion-opacity': 0.9,
      'fill-extrusion-vertical-gradient': true
    }
  }, true);
  addLayer(map, {
    id: 'municipality-lines', type: 'line', source: 'br-municipalities',
    paint: { 'line-color': lineColor, 'line-width': 0.8, 'line-opacity': 0.9 }
  }, true);
  addLayer(map, {
    id: 'municipality-selection', type: 'line', source: 'br-municipalities',
    filter: ['==', ['get', 'code'], ''],
    paint: { 'line-color': '#38d4df', 'line-width': 3, 'line-opacity': 1 }
  }, true);
  addLayer(map, {
    id: 'epi-municipality-2d', type: 'fill', source: 'br-municipalities',
    paint: { 'fill-color': countColorExpression(1), 'fill-opacity': 0.85 }
  }, true);
  addLayer(map, {
    id: 'epi-municipality-3d', type: 'fill-extrusion', source: 'br-municipalities',
    paint: {
      'fill-extrusion-color': countColorExpression(1),
      'fill-extrusion-height': countHeightExpression(1),
      'fill-extrusion-base': 0,
      'fill-extrusion-opacity': 0.95,
      'fill-extrusion-vertical-gradient': true
    }
  }, true);
  addLayer(map, {
    id: 'health-density', type: 'heatmap', source: 'health-density-points',
    paint: {
      'heatmap-weight': 0.7,
      'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 3, 0.7, 9, 1.8],
      'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 3, 18, 9, 32],
      'heatmap-opacity': 0.72,
      'heatmap-color': heatmapColorExpression()
    }
  }, true);
  addLayer(map, {
    id: 'health-clusters', type: 'circle', source: 'health-points', filter: ['has', 'point_count'],
    paint: {
      'circle-color': '#087c9e',
      'circle-radius': ['step', ['get', 'point_count'], 16, 20, 20, 100, 25, 500, 31],
      'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2, 'circle-opacity': 0.92
    }
  });
  addLayer(map, {
    id: 'health-cluster-count', type: 'symbol', source: 'health-points', filter: ['has', 'point_count'],
    layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-size': 12, 'text-font': ['Noto Sans Regular'] },
    paint: { 'text-color': '#ffffff' }
  });
  addLayer(map, {
    id: 'health-point', type: 'circle', source: 'health-points', filter: ['!', ['has', 'point_count']],
    paint: {
      'circle-color': '#087c9e', 'circle-radius': 5.5,
      'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.8
    }
  });
  addLayer(map, {
    id: 'tourism-point', type: 'circle', source: 'tourism-points',
    filter: ['!=', ['get', 'id'], CHRIST_REDEEMER_ID],
    paint: {
      'circle-color': categoryExpression(), 'circle-radius': 9,
      'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2.4,
      'circle-opacity': 0.96
    }
  });
  addLayer(map, {
    id: 'tourism-3d', type: 'fill-extrusion', source: 'tourism-models',
    paint: {
      'fill-extrusion-color': ['get', 'color'],
      'fill-extrusion-height': ['get', 'height'],
      'fill-extrusion-base': ['get', 'base'],
      'fill-extrusion-opacity': 0.98,
      'fill-extrusion-vertical-gradient': true
    }
  });
  addLayer(map, {
    id: 'tourism-3d-outline', type: 'line', source: 'tourism-models',
    paint: {
      'line-color': isDarkTheme() ? '#e0f4f5' : '#49636b',
      'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.35, 9, 0.85, 13, 1.15],
      'line-opacity': isDarkTheme() ? 0.46 : 0.58
    }
  });
  addLayer(map, {
    id: 'christ-redentor-3d', type: 'fill-extrusion', source: 'christ-redentor-models',
    paint: {
      'fill-extrusion-color': ['get', 'color'],
      'fill-extrusion-height': ['get', 'height'],
      'fill-extrusion-base': ['get', 'base'],
      'fill-extrusion-opacity': 1,
      'fill-extrusion-vertical-gradient': true
    }
  });
  addLayer(map, {
    id: 'christ-redentor-3d-outline', type: 'line', source: 'christ-redentor-models',
    paint: { 'line-color': isDarkTheme() ? '#ffffff' : '#5d6768', 'line-width': 0.95, 'line-opacity': 0.72 }
  });
  addLayer(map, {
    id: 'christ-redentor-point', type: 'circle', source: 'tourism-points',
    filter: ['==', ['get', 'id'], CHRIST_REDEEMER_ID],
    paint: {
      'circle-color': '#e9e6dc', 'circle-radius': 8.5,
      'circle-stroke-color': '#8c8980', 'circle-stroke-width': 2.2,
      'circle-opacity': 1
    }
  });
  addLayer(map, {
    id: 'christ-redentor-label', type: 'symbol', source: 'tourism-points', minzoom: 3.0,
    filter: ['==', ['get', 'id'], CHRIST_REDEEMER_ID],
    layout: {
      'text-field': 'Cristo Redentor', 'text-size': 12,
      'text-font': ['Noto Sans Bold'], 'text-offset': [0, 1.35],
      'text-anchor': 'top', 'text-allow-overlap': false
    },
    paint: {
      'text-color': isDarkTheme() ? '#f4f8fb' : '#18394c',
      'text-halo-color': isDarkTheme() ? '#102332' : '#ffffff',
      'text-halo-width': 1.6
    }
  });
  addLayer(map, {
    id: 'tourism-municipality-label', type: 'symbol', source: 'tourism-points', minzoom: 3.6, maxzoom: 5.4,
    filter: ['!=', ['get', 'id'], CHRIST_REDEEMER_ID],
    layout: {
      'text-field': ['coalesce', ['get', 'municipality'], ''], 'text-size': 10.5,
      'text-font': ['Noto Sans Regular'], 'text-offset': [0, 1.25],
      'text-anchor': 'top', 'text-allow-overlap': false, 'text-max-width': 8
    },
    paint: {
      'text-color': isDarkTheme() ? '#f4f8fb' : '#18394c',
      'text-halo-color': isDarkTheme() ? '#102332' : '#ffffff',
      'text-halo-width': 1.4
    }
  });
  addLayer(map, {
    id: 'tourism-label', type: 'symbol', source: 'tourism-points', minzoom: 5.4,
    filter: ['!=', ['get', 'id'], CHRIST_REDEEMER_ID],
    layout: {
      'text-field': ['get', 'name'], 'text-size': 11,
      'text-font': ['Noto Sans Regular'], 'text-offset': [0, 1.25],
      'text-anchor': 'top', 'text-allow-overlap': false,
      'text-max-width': 10
    },
    paint: {
      'text-color': isDarkTheme() ? '#f4f8fb' : '#18394c',
      'text-halo-color': isDarkTheme() ? '#102332' : '#ffffff',
      'text-halo-width': 1.4
    }
  });
  addLayer(map, {
    id: 'state-labels', type: 'symbol', source: 'br-states', minzoom: 2.6, maxzoom: 6.3,
    layout: {
      'text-field': ['get', 'abbreviation'], 'text-size': ['interpolate', ['linear'], ['zoom'], 2.6, 10, 5, 13],
      'text-font': ['Noto Sans Bold'], 'text-allow-overlap': false,
      'text-ignore-placement': false
    },
    paint: {
      'text-color': isDarkTheme() ? '#e9f6fb' : '#17394e',
      'text-halo-color': isDarkTheme() ? '#102332' : '#ffffff', 'text-halo-width': 1.5
    }
  });
  addLayer(map, {
    id: 'municipality-labels', type: 'symbol', source: 'br-municipalities', minzoom: 6.2,
    layout: {
      'text-field': ['get', 'name'], 'text-size': ['interpolate', ['linear'], ['zoom'], 6.2, 9, 9, 12],
      'text-font': ['Noto Sans Regular'], 'text-allow-overlap': false,
      'text-ignore-placement': false, 'text-max-width': 9
    },
    paint: {
      'text-color': isDarkTheme() ? '#eff7fb' : '#234457',
      'text-halo-color': isDarkTheme() ? '#102332' : '#ffffff', 'text-halo-width': 1.25
    }
  });
  // Keep territorial outlines above choropleth fills and below point layers.
  for (const id of ['state-lines', 'state-selection', 'municipality-lines', 'municipality-selection']) {
    if (map.getLayer(id) && map.getLayer('health-density')) map.moveLayer(id, 'health-density');
  }
}

function setLayerVisibility(map, id, visible) {
  if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none');
}

function syncLayers(map, { mode, layers, selectedState, municipalitiesLoaded, hasEpidemiology }) {
  const national = !selectedState;
  const statesOn = layers.stateBoundaries && national;
  const municipalitiesOn = layers.municipalBoundaries && selectedState && municipalitiesLoaded;
  const municipalEpidemiologyOn = selectedState && municipalitiesLoaded;
  const epiOn = layers.epidemiology && hasEpidemiology;
  const threeD = mode === '3d';
  setLayerVisibility(map, 'state-fill-2d', statesOn && !threeD && !epiOn);
  setLayerVisibility(map, 'state-extrusion-3d', statesOn && threeD && !epiOn);
  setLayerVisibility(map, 'state-lines', layers.stateBoundaries && national);
  setLayerVisibility(map, 'state-selection', layers.stateBoundaries && Boolean(selectedState));
  setLayerVisibility(map, 'epi-fill-2d', national && epiOn && !threeD);
  setLayerVisibility(map, 'epi-extrusion-3d', national && epiOn && threeD);
  setLayerVisibility(map, 'municipality-fill-2d', municipalitiesOn && !threeD && !epiOn);
  setLayerVisibility(map, 'municipality-extrusion-3d', municipalitiesOn && threeD && !epiOn);
  setLayerVisibility(map, 'municipality-lines', municipalitiesOn);
  setLayerVisibility(map, 'municipality-selection', municipalitiesOn);
  setLayerVisibility(map, 'epi-municipality-2d', municipalEpidemiologyOn && epiOn && !threeD);
  setLayerVisibility(map, 'epi-municipality-3d', municipalEpidemiologyOn && epiOn && threeD);
  setLayerVisibility(map, 'health-density', layers.facilityDensity);
  if (map.getLayer('health-density')) map.setPaintProperty('health-density', 'heatmap-opacity', threeD ? 0.5 : 0.72);
  setLayerVisibility(map, 'health-clusters', layers.healthFacilities);
  setLayerVisibility(map, 'health-cluster-count', layers.healthFacilities);
  setLayerVisibility(map, 'health-point', layers.healthFacilities);
  setLayerVisibility(map, 'tourism-point', layers.tourism && !threeD);
  setLayerVisibility(map, 'tourism-3d', layers.tourism && threeD);
  setLayerVisibility(map, 'tourism-3d-outline', layers.tourism && threeD);
  setLayerVisibility(map, 'christ-redentor-3d', layers.christRedeemer && threeD);
  setLayerVisibility(map, 'christ-redentor-3d-outline', layers.christRedeemer && threeD);
  setLayerVisibility(map, 'christ-redentor-point', layers.christRedeemer && !threeD);
  setLayerVisibility(map, 'christ-redentor-label', layers.christRedeemer);
  setLayerVisibility(map, 'tourism-label', layers.tourism);
  setLayerVisibility(map, 'tourism-municipality-label', layers.tourism);
  setLayerVisibility(map, 'state-labels', layers.cities && national);
  setLayerVisibility(map, 'municipality-labels', layers.cities && Boolean(selectedState) && municipalitiesLoaded);
}

function createPopupNode(maplibre, feature) {
  const properties = feature.properties || {};
  const content = document.createElement('div');
  content.className = 'geospatial-popup';
  const title = document.createElement('strong');
  title.textContent = safeText(properties.name, 'Local sem nome publicado');
  content.appendChild(title);
  const detail = document.createElement('span');
  const municipality = safeText(properties.municipality || properties.city);
  const uf = safeText(properties.uf);
  const category = safeText(properties.category);
  const modelTitle = safeText(properties.modelTitle);
  const facilityCode = feature.layer?.id === 'health-point' && safeText(properties.id)
    ? `CNES: ${safeText(properties.id)}`
    : '';
  detail.textContent = [municipality, uf, category, facilityCode].filter(Boolean).join(' · ');
  if (detail.textContent) content.appendChild(detail);
  if (modelTitle) {
    const model = document.createElement('small');
    model.textContent = modelTitle;
    model.style.color = '#4f8191';
    content.appendChild(model);
  }
  const sourceUrl = safeText(properties.sourceUrl);
  if (sourceUrl.startsWith('https://www.openstreetmap.org/')) {
    const link = document.createElement('a');
    link.href = sourceUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = 'Abrir fonte cartográfica';
    content.appendChild(link);
  }
  return content;
}

function asInitialLayers(value, defaults) {
  const source = Array.isArray(value)
    ? Object.fromEntries(value.filter(layer => layer && typeof layer.key === 'string').map(layer => [
      ({ 'facility-density': 'facilityDensity', 'health-facilities': 'healthFacilities' })[layer.key] || layer.key,
      Boolean(layer.enabled)
    ]))
    : value;
  if (!source || typeof source !== 'object') return defaults;
  return { ...defaults, ...source };
}

export default function BrazilGeospatialMap({
  statesGeojson,
  facilities = [],
  epidemiologyData = null,
  context = {},
  unitLabel = 'registros na página',
  mode = '3d',
  compact = false,
  showLayerPanel = true,
  initialView = null,
  initialLayers = null,
  selectedPointId,
  onSelectPoint,
  onViewChange,
  onLayersChange,
  onRenderFailure
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const maplibreRef = useRef(null);
  const requestSequenceRef = useRef(0);
  const cameraMemoryRef = useRef(BRAZIL_VIEW);
  const failureReportedRef = useRef(false);
  const [themeVersion, setThemeVersion] = useState(isDarkTheme() ? 'dark' : 'light');
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [selectedState, setSelectedState] = useState(null);
  const [selectedTerritory, setSelectedTerritory] = useState(null);
  const [municipalities, setMunicipalities] = useState(null);
  const [municipalityStatus, setMunicipalityStatus] = useState({ loading: false, error: '' });
  const [layers, setLayers] = useState(() => ({
    healthFacilities: facilities.length > 0,
    facilityDensity: false,
    tourism: true,
    christRedeemer: true,
    stateBoundaries: true,
    municipalBoundaries: true,
    cities: true,
    epidemiology: Boolean(epidemiologyData)
  }));
  const userTouchedLayersRef = useRef(false);
  const layerDefaults = useMemo(() => ({
    healthFacilities: facilities.length > 0,
    facilityDensity: false,
    tourism: true,
    christRedeemer: true,
    stateBoundaries: true,
    municipalBoundaries: true,
    cities: true,
    epidemiology: Boolean(epidemiologyData)
  }), [facilities.length, Boolean(epidemiologyData)]);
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
        properties: {
          ...feature.properties,
          facilityCount: facilityCountsByUf.get(feature.properties.code) || 0,
          hasFacilityData: facilityCountsByUf.has(feature.properties.code)
        }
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
    mode, layers, selectedState, selectedPointId, facilities, epidemiologyData,
    stateFeatures, municipalityFeatures, onSelectPoint, onViewChange, onLayersChange,
    hasEpidemiology, municipalitiesLoaded: municipalityCount > 0
  };

  useEffect(() => {
    const observer = new MutationObserver(() => setThemeVersion(isDarkTheme() ? 'dark' : 'light'));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setLayers(current => asInitialLayers(initialLayers ? JSON.parse(initialLayerKey) : null, { ...layerDefaults, ...current }));
    // Applying saved layer state is intentional when a saved map view arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialLayerKey, layerDefaults]);

  useEffect(() => {
    if (userTouchedLayersRef.current || initialLayers) return;
    setLayers(current => ({
      ...current,
      healthFacilities: facilities.length > 0,
      epidemiology: hasEpidemiology
    }));
  }, [facilities.length, hasEpidemiology, initialLayers]);

  useEffect(() => {
    onLayersChange?.(layers);
  }, [layers, onLayersChange]);

  useEffect(() => {
    let canceled = false;
    failureReportedRef.current = false;
    setReady(false);
    setLoadError('');
    const styleUrl = themeVersion === 'dark' ? DARK_STYLE : LIGHT_STYLE;
    let timeoutId;
    let resizeObserver = null;
    let resizeFrame = 0;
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
        const map = new maplibre.Map({
          container: containerRef.current,
          style: styleUrl,
          center: [Number.isFinite(startLng) ? startLng : BRAZIL_VIEW.center_lng, Number.isFinite(startLat) ? startLat : BRAZIL_VIEW.center_lat],
          zoom: Number.isFinite(Number(start.zoom)) ? Number(start.zoom) : BRAZIL_VIEW.zoom,
          bearing: Number(start.bearing) || BRAZIL_VIEW.bearing,
          pitch: mode === '3d' ? 58 : 0,
          maxPitch: 68,
          maxZoom: 15,
          minZoom: 2.2,
          antialias: !window.matchMedia('(max-width: 680px)').matches && window.devicePixelRatio <= 1.5,
          attributionControl: false,
          cooperativeGestures: true,
          renderWorldCopies: false,
          fadeDuration: 180
        });
        mapRef.current = map;
        if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
          resizeObserver = new ResizeObserver(() => {
            window.cancelAnimationFrame(resizeFrame);
            resizeFrame = window.requestAnimationFrame(() => {
              if (!canceled && mapRef.current === map) map.resize();
            });
          });
          resizeObserver.observe(containerRef.current);
        }
        map.addControl(new maplibre.NavigationControl({ showCompass: true, visualizePitch: true }), 'top-right');
        map.addControl(new maplibre.GeolocateControl({
          positionOptions: { enableHighAccuracy: false },
          trackUserLocation: false,
          showUserLocation: true
        }), 'top-right');
        map.addControl(new maplibre.AttributionControl({
          compact: true,
          customAttribution: 'Malhas territoriais: IBGE · Pontos turísticos: © colaboradores do OpenStreetMap, ODbL 1.0'
        }), 'bottom-right');
        map.once('load', () => {
          if (canceled) return;
          try {
            addSources(map);
            addLayers(map);
            map.resize();
            setReady(true);
            if (timeoutId) window.clearTimeout(timeoutId);
          } catch (error) {
            setLoadError(error?.message || 'Não foi possível iniciar as camadas geográficas.');
            onRenderFailure?.(error);
          }
        });
        map.on('error', event => {
          if (!map.isStyleLoaded() && event?.error && !canceled) {
            const error = new Error('O serviço cartográfico não respondeu. A visão alternativa 2D será carregada.');
            if (!failureReportedRef.current) {
              failureReportedRef.current = true;
              setLoadError(error.message);
              onRenderFailure?.(error);
            }
          }
        });
        map.on('moveend', () => {
          const center = map.getCenter();
          const view = { center_lat: center.lat, center_lng: center.lng, zoom: map.getZoom(), bearing: map.getBearing() };
          cameraMemoryRef.current = view;
          latestRef.current?.onViewChange?.(view);
        });
        timeoutId = window.setTimeout(() => {
          if (!canceled && !map.loaded()) {
            const error = new Error('O mapa base excedeu o tempo de carregamento. A visão alternativa 2D será carregada.');
            if (!failureReportedRef.current) {
              failureReportedRef.current = true;
              setLoadError(error.message);
              onRenderFailure?.(error);
            }
          }
        }, 18000);
      } catch (error) {
        if (canceled) return;
        setLoadError(error?.message || 'MapLibre GL/WebGL não está disponível neste navegador.');
        onRenderFailure?.(error);
      }
    })();
    return () => {
      canceled = true;
      if (timeoutId) window.clearTimeout(timeoutId);
      resizeObserver?.disconnect();
      window.cancelAnimationFrame(resizeFrame);
      mapRef.current?.remove();
      mapRef.current = null;
      maplibreRef.current = null;
    };
    // The map is rebuilt only when the base style changes; latestRef carries the rest.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [themeVersion]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    if (map.getSource('br-states')) map.getSource('br-states').setData(stateFeatures);
  }, [stateFeatures, ready]);

  useEffect(() => {
    const map = mapRef.current;
    const maplibre = maplibreRef.current;
    if (!map || !ready || !maplibre || !hasEpidemiology) return;
    const affected = stateFeatures.features.filter(feature => feature.properties?.hasData);
    if (!affected.length) return;
    const bounds = new maplibre.LngLatBounds();
    for (const feature of affected) {
      const extent = geometryBounds(feature.geometry);
      if (extent) {
        bounds.extend(extent[0]);
        bounds.extend(extent[1]);
      }
    }
    if (!bounds.isEmpty()) {
      map.fitBounds(bounds, {
        padding: { top: 88, bottom: 72, left: 64, right: 64 },
        maxZoom: affected.length === 1 ? 5.8 : 4.8,
        duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 760
      });
    }
  }, [stateFeatures, ready, hasEpidemiology]);



  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    if (map.getSource('br-municipalities')) map.getSource('br-municipalities').setData(municipalityFeatures);
  }, [municipalityFeatures, ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    if (map.getSource('health-points')) map.getSource('health-points').setData(facilitiesGeojson);
    if (map.getSource('health-density-points')) map.getSource('health-density-points').setData(facilitiesGeojson);
    if (map.getSource('tourism-points')) map.getSource('tourism-points').setData(tourismGeojson);
  }, [facilitiesGeojson, tourismGeojson, ready]);

  useEffect(() => {
    const map = mapRef.current;
    const maplibre = maplibreRef.current;
    if (!map || !ready || !maplibre || !initialView) return;
    const centerLng = Number(initialView.center_lng);
    const centerLat = Number(initialView.center_lat);
    map.jumpTo({
      center: [Number.isFinite(centerLng) ? centerLng : BRAZIL_VIEW.center_lng, Number.isFinite(centerLat) ? centerLat : BRAZIL_VIEW.center_lat],
      zoom: Number.isFinite(Number(initialView.zoom)) ? Number(initialView.zoom) : BRAZIL_VIEW.zoom,
      bearing: Number(initialView.bearing) || BRAZIL_VIEW.bearing
    });
  }, [initialView?.center_lat, initialView?.center_lng, initialView?.zoom, initialView?.bearing, ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !map.getLayer('health-point')) return;
    const selectedId = selectedPointId ? String(selectedPointId) : '';
    map.setPaintProperty('health-point', 'circle-color', ['case', ['==', ['get', 'id'], selectedId], '#ef9140', '#087c9e']);
    map.setPaintProperty('health-point', 'circle-radius', ['case', ['==', ['get', 'id'], selectedId], 8, 5.5]);
    if (!selectedId) return;
    const selected = facilities.find(point => String(point.id) === selectedId);
    if (selected) map.flyTo({ center: [selected.lng, selected.lat], zoom: Math.max(10, map.getZoom()), duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 560 });
  }, [selectedPointId, facilities, ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const threeD = mode === '3d';
    map.easeTo({ pitch: threeD ? 58 : 0, bearing: threeD ? map.getBearing() : 0, duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 420 });
  }, [mode, ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    syncLayers(map, { mode, layers, selectedState, municipalitiesLoaded: municipalityCount > 0, hasEpidemiology });
    const paintForCounts = (layerId, max) => {
      const layer = map.getLayer(layerId);
      if (!layer) return;
      const isExtrusion = layer.type === 'fill-extrusion';
      map.setPaintProperty(layerId, isExtrusion ? 'fill-extrusion-color' : 'fill-color', countColorExpression(max));
      if (isExtrusion) map.setPaintProperty(layerId, 'fill-extrusion-height', countHeightExpression(max));
    };
    paintForCounts('epi-fill-2d', maxStateCount);
    paintForCounts('epi-extrusion-3d', maxStateCount);
    paintForCounts('epi-municipality-2d', maxMunicipalityCount);
    paintForCounts('epi-municipality-3d', maxMunicipalityCount);
    if (map.getLayer('state-selection')) map.setFilter('state-selection', ['==', ['get', 'code'], selectedState || '']);
    if (map.getLayer('municipality-selection')) map.setFilter('municipality-selection', ['==', ['get', 'code'], selectedTerritory?.level === 'municipality' ? selectedTerritory.code : '']);
  }, [mode, layers, selectedState, selectedTerritory, municipalityCount, hasEpidemiology, maxStateCount, maxMunicipalityCount, ready]);

  // O Cristo Redentor permanece como marco 3D independente dos demais atrativos.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || mode !== '3d' || !layers.christRedeemer || !CHRIST_REDEEMER) return undefined;

    const groundOf = point => touristGroundHeight(point, {
      selectedState, layers, hasEpidemiology, municipalityCount,
      municipalityFeatures, stateFeatures, maxStateCount, maxMunicipalityCount
    });
    const update = () => {
      const source = map.getSource('christ-redentor-models');
      if (!source) return;
      source.setData(touristModelCollection([CHRIST_REDEEMER], {
        zoom: map.getZoom(),
        colors: CATEGORY_COLORS,
        groundOf
      }));
    };

    update();
    map.on('zoomend', update);
    return () => map.off('zoomend', update);
  }, [
    ready, mode, layers, selectedState, hasEpidemiology, municipalityCount,
    stateFeatures, municipalityFeatures, maxStateCount, maxMunicipalityCount
  ]);

  // Constrói marcadores turísticos simbólicos em 3D, apoiados na altura da camada territorial visível.
  // As dimensões são expressas em metros de mapa para manter o símbolo legível durante a navegação.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || mode !== '3d' || !layers.tourism) return undefined;

    const groundOf = point => touristGroundHeight(point, {
      selectedState, layers, hasEpidemiology, municipalityCount,
      municipalityFeatures, stateFeatures, maxStateCount, maxMunicipalityCount
    });

    const update = () => {
      const source = map.getSource('tourism-models');
      if (!source) return;
      source.setData(touristModelCollection(GENERAL_TOURIST_ATTRACTIONS, {
        zoom: map.getZoom(),
        colors: CATEGORY_COLORS,
        groundOf
      }));
    };

    update();
    map.on('zoomend', update);
    return () => map.off('zoomend', update);
  }, [
    ready, mode, layers, selectedState, hasEpidemiology, municipalityCount,
    stateFeatures, municipalityFeatures, maxStateCount, maxMunicipalityCount
  ]);

  const selectState = useCallback(async (feature, map) => {
    const code = feature?.properties?.code || stateCodeFromFeature(feature);
    const state = ufByCode(code);
    if (!state) return;
    const selected = { level: 'state', code, uf: state.sigla, name: areaName(feature, 'state'), records: feature.properties?.records || 0, hasData: Boolean(feature.properties?.hasData) };
    setSelectedState(code);
    setSelectedTerritory({ ...selected, facilityCount: feature.properties?.facilityCount || 0, hasFacilityData: Boolean(feature.properties?.hasFacilityData) });
    setMunicipalities(null);
    setMunicipalityStatus({ loading: true, error: '' });
    const sequence = ++requestSequenceRef.current;
    const bounds = geometryBounds(feature.geometry);
    if (bounds) map.fitBounds(bounds, { padding: { top: 72, bottom: 52, left: 52, right: 52 }, maxZoom: 7.2, duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 720 });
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
  }, []);

  const returnToBrazil = useCallback(() => {
    requestSequenceRef.current += 1;
    setSelectedState(null);
    setSelectedTerritory(null);
    setMunicipalities(null);
    setMunicipalityStatus({ loading: false, error: '' });
    const map = mapRef.current;
    if (map) map.flyTo({ center: [BRAZIL_VIEW.center_lng, BRAZIL_VIEW.center_lat], zoom: BRAZIL_VIEW.zoom, bearing: BRAZIL_VIEW.bearing, pitch: mode === '3d' ? 58 : 0, duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 620 });
  }, [mode]);

  useEffect(() => {
    const map = mapRef.current;
    const maplibre = maplibreRef.current;
    if (!map || !ready || !maplibre) return;
    const onClick = event => {
      const current = latestRef.current;
      const visibleLayers = [];
      if (current.layers.healthFacilities) visibleLayers.push('health-point', 'health-clusters', 'health-cluster-count');
      if (current.layers.tourism) visibleLayers.push(current.mode === '3d' ? 'tourism-3d' : 'tourism-point');
      if (current.layers.christRedeemer) visibleLayers.push(
        current.mode === '3d' ? 'christ-redentor-3d' : 'christ-redentor-point',
        'christ-redentor-label'
      );
      if (current.selectedState && (current.layers.municipalBoundaries || (current.layers.epidemiology && current.hasEpidemiology))) visibleLayers.push(
        current.mode === '3d' ? 'municipality-extrusion-3d' : 'municipality-fill-2d',
        current.mode === '3d' ? 'epi-municipality-3d' : 'epi-municipality-2d'
      );
      if (current.layers.stateBoundaries || (current.layers.epidemiology && current.hasEpidemiology)) visibleLayers.push(
        current.mode === '3d' ? 'state-extrusion-3d' : 'state-fill-2d',
        current.mode === '3d' ? 'epi-extrusion-3d' : 'epi-fill-2d'
      );
      const hits = map.queryRenderedFeatures(event.point, { layers: visibleLayers.filter(id => map.getLayer(id)) });
      const cluster = hits.find(feature => feature.layer.id === 'health-clusters' || feature.layer.id === 'health-cluster-count');
      if (cluster?.properties?.cluster_id !== undefined) {
        map.getSource('health-points')?.getClusterExpansionZoom(cluster.properties.cluster_id, (error, zoom) => {
          if (!error && Number.isFinite(zoom)) map.easeTo({ center: cluster.geometry.coordinates, zoom: zoom + 0.2, duration: 420 });
        });
        return;
      }
      const point = hits.find(feature => ['health-point', 'tourism-point', 'tourism-3d', 'christ-redentor-point', 'christ-redentor-3d', 'christ-redentor-label'].includes(feature.layer.id));
      if (point) {
        if (point.layer.id === 'health-point') current.onSelectPoint?.(String(point.properties.id));
        new maplibre.Popup({ closeButton: true, closeOnClick: true, maxWidth: '280px' })
          .setLngLat(['tourism-3d', 'christ-redentor-3d'].includes(point.layer.id)
            ? [Number(point.properties.lon), Number(point.properties.lat)]
            : point.geometry.coordinates)
          .setDOMContent(createPopupNode(maplibre, point))
          .addTo(map);
        return;
      }
      const municipality = hits.find(feature => feature.layer.id.startsWith('municipality-'));
      if (municipality) {
        const props = municipality.properties || {};
        setSelectedTerritory({
          level: 'municipality', code: props.code || municipalityCodeFromFeature(municipality),
          uf: ufByCode(props.stateCode)?.sigla || '', name: areaName(municipality, 'municipality'),
          records: props.records || 0, hasData: Boolean(props.hasData)
        });
        return;
      }
      const stateFeature = hits.find(feature => feature.layer.id.startsWith('state-'));
      if (stateFeature) selectState(stateFeature, map);
    };
    const onMove = event => {
      const current = latestRef.current;
      const layersToInspect = [
        current.layers.tourism && (current.mode === '3d' ? 'tourism-3d' : 'tourism-point'),
        current.layers.christRedeemer && (current.mode === '3d' ? 'christ-redentor-3d' : 'christ-redentor-point'),
        current.layers.christRedeemer && 'christ-redentor-label',
        current.layers.healthFacilities && 'health-point',
        current.selectedState && (current.layers.municipalBoundaries || (current.layers.epidemiology && current.hasEpidemiology)) && (current.mode === '3d' ? 'municipality-extrusion-3d' : 'municipality-fill-2d'),
        current.selectedState && (current.layers.municipalBoundaries || (current.layers.epidemiology && current.hasEpidemiology)) && (current.mode === '3d' ? 'epi-municipality-3d' : 'epi-municipality-2d'),
        (current.layers.stateBoundaries || (current.layers.epidemiology && current.hasEpidemiology)) && (current.mode === '3d' ? 'state-extrusion-3d' : 'state-fill-2d'),
        (current.layers.stateBoundaries || (current.layers.epidemiology && current.hasEpidemiology)) && (current.mode === '3d' ? 'epi-extrusion-3d' : 'epi-fill-2d')
      ].filter(Boolean).filter(id => map.getLayer(id));
      const hit = layersToInspect.length ? map.queryRenderedFeatures(event.point, { layers: layersToInspect })[0] : null;
      map.getCanvas().style.cursor = hit ? 'pointer' : '';
    };
    map.on('click', onClick);
    map.on('mousemove', onMove);
    return () => { map.off('click', onClick); map.off('mousemove', onMove); };
  }, [ready, selectState]);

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

  return <section className={`brazil-geospatial-map ${compact ? 'brazil-geospatial-map-compact' : ''}`} aria-label="Exploração geográfica do Brasil">
    <div ref={containerRef} className="brazil-geospatial-canvas" role="application" aria-label={`Mapa ${mode === '3d' ? '3D' : '2D'} do Brasil. Selecione uma Unidade da Federação para explorar os municípios.`} />
    {!ready && !loadError && <div className="geospatial-loading" role="status"><LoaderCircle size={17} className="geospatial-spinner" /> Carregando mapa e malhas oficiais…</div>}
    {loadError && <div className="geospatial-error" role="alert"><b>Mapa temporariamente indisponível</b><span>{loadError}</span><small>Os limites estaduais usam a API territorial já conectada à plataforma. A base vetorial externa mantém créditos visíveis quando disponível.</small></div>}
    {ready && <>
      <div className="geospatial-map-actions">
        {selectedState
          ? <button type="button" onClick={returnToBrazil}><ArrowLeft size={14} /> Brasil</button>
          : <button type="button" onClick={returnToBrazil}><RotateCcw size={14} /> Reposicionar Brasil</button>}
        {selectedState && <span>{ufByCode(selectedState)?.nome || 'Unidade da Federação'}{municipalityStatus.loading ? ' · carregando municípios…' : ''}</span>}
        {!selectedState && mode === '3d' && <span className="geospatial-interaction-tip"><MousePointer2 size={12} /> Arraste para girar · role para aproximar</span>}
      </div>
      {showLayerPanel && <details className="geospatial-layer-panel" open={!compact}>
        <summary><Layers3 size={15} /> Camadas</summary>
        <div className="geospatial-layer-options">
          {layerItems.map(([key, label, available]) => <label key={key} className={!available ? 'is-unavailable' : ''} title={!available && key === 'epidemiology' ? 'Consulte uma base epidemiológica para habilitar esta camada.' : undefined}>
            <input type="checkbox" checked={Boolean(layers[key])} disabled={!available} onChange={() => toggleLayer(key)} />
            <span>{label}</span>
          </label>)}
        </div>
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
    <div className="geospatial-map-provenance">Malhas: IBGE · Base: OpenFreeMap / OpenMapTiles / OSM · 27 atrativos turísticos (26 estados + DF; OSM/ODbL), modelos 3D simbólicos; não é inventário completo nem dado do SUS.</div>
  </section>;
}
