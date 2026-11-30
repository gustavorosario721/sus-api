import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, ArrowLeft, Building2, Layers3, MapPinned, Maximize2, Search, ShieldCheck } from 'lucide-react';
import { getGeoBrazil, getGeoStates, getGeoMunicipalitiesByState } from '../api';
import { supabase } from '../supabase';
import './BrazilMap3D.css';

const MAPLIBRE_VERSION = '6.20.0';
const MAPLIBRE_MODULE_URL = 'https://unpkg.com/maplibre-gl@' + MAPLIBRE_VERSION + '/dist/maplibre-gl.mjs';
let mapLibrePromise;

const UF = {
  '11': ['RO', 'Rondônia'], '12': ['AC', 'Acre'], '13': ['AM', 'Amazonas'], '14': ['RR', 'Roraima'],
  '15': ['PA', 'Pará'], '16': ['AP', 'Amapá'], '17': ['TO', 'Tocantins'], '21': ['MA', 'Maranhão'],
  '22': ['PI', 'Piauí'], '23': ['CE', 'Ceará'], '24': ['RN', 'Rio Grande do Norte'], '25': ['PB', 'Paraíba'],
  '26': ['PE', 'Pernambuco'], '27': ['AL', 'Alagoas'], '28': ['SE', 'Sergipe'], '29': ['BA', 'Bahia'],
  '31': ['MG', 'Minas Gerais'], '32': ['ES', 'Espírito Santo'], '33': ['RJ', 'Rio de Janeiro'],
  '35': ['SP', 'São Paulo'], '41': ['PR', 'Paraná'], '42': ['SC', 'Santa Catarina'],
  '43': ['RS', 'Rio Grande do Sul'], '50': ['MS', 'Mato Grosso do Sul'], '51': ['MT', 'Mato Grosso'],
  '52': ['GO', 'Goiás'], '53': ['DF', 'Distrito Federal']
};
const UF_BY_ABBR = Object.fromEntries(Object.entries(UF).map(([code, [abbr, name]]) => [abbr, code]).concat(Object.entries(UF).map(([code, [, name]]) => [name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase(), code])));
const VALUE_FIELDS = [
  'taxa_incidencia', 'incidencia_100mil', 'coeficiente_incidencia', 'taxa',
  'registros_na_pagina', 'doses_aplicadas', 'casos_confirmados', 'quantidade', 'total'
];

function loadMapLibre() {
  if (!mapLibrePromise) {
    mapLibrePromise = new Promise((resolve, reject) => {
      let link = document.querySelector('link[data-maplibre-css]');
      if (!link) {
        link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = 'https://unpkg.com/maplibre-gl@' + MAPLIBRE_VERSION + '/dist/maplibre-gl.css';
        link.dataset.maplibreCss = 'true';
        document.head.appendChild(link);
      }
      import(/* @vite-ignore */ MAPLIBRE_MODULE_URL).then(resolve).catch(error => {
        mapLibrePromise = null;
        reject(error);
      });
    });
  }
  return mapLibrePromise;
}

function readField(row, names) {
  if (!row || typeof row !== 'object') return undefined;
  for (const name of names) {
    const key = Object.keys(row).find(item => item.toLowerCase() === name.toLowerCase());
    if (key && row[key] !== null && row[key] !== undefined && row[key] !== '') return row[key];
  }
  return undefined;
}

function numberValue(value) {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(String(value).replace(',', '.'));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function ufCode(value) {
  const raw = String(value ?? '').trim().toUpperCase();
  if (UF[raw]) return raw;
  if (UF_BY_ABBR[raw]) return UF_BY_ABBR[raw];
  const digits = raw.replace(/\D/g, '');
  return digits ? digits.slice(-2).padStart(2, '0') : null;
}

function featureCode(feature, municipality = false) {
  const props = feature?.properties || {};
  const raw = municipality
    ? (props.codarea ?? props.CD_MUN ?? props.cd_mun ?? feature?.id)
    : (props.codarea ?? props.CD_UF ?? props.cd_uf ?? feature?.id);
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (municipality) return digits.length === 7 ? digits : null;
  return digits ? digits.slice(-2).padStart(2, '0') : null;
}

function normalizeIndicator(rows) {
  const metricField = VALUE_FIELDS.find(field => rows.some(row => numberValue(readField(row, [field])) !== null));
  const valuesByState = new Map();
  const valuesByMunicipality = new Map();
  if (!metricField) return { valuesByState, valuesByMunicipality, metricField: null, metricLabel: 'Indicador não disponível' };

  for (const row of rows) {
    const value = numberValue(readField(row, [metricField]));
    if (value === null) continue;
    const rawMunicipality = String(readField(row, ['id_municip', 'id_municipio', 'co_ibge', 'codigo_municipio']) ?? '').replace(/\D/g, '');
    const municipalityCode = rawMunicipality.length === 7 ? rawMunicipality : null;
    const state = municipalityCode ? municipalityCode.slice(0, 2) : ufCode(readField(row, ['sg_uf', 'uf', 'codigo_uf']));
    if (state) valuesByState.set(state, (valuesByState.get(state) || 0) + value);
    if (municipalityCode) valuesByMunicipality.set(municipalityCode, (valuesByMunicipality.get(municipalityCode) || 0) + value);
  }

  const labels = {
    taxa_incidencia: 'Taxa de incidência',
    incidencia_100mil: 'Incidência por 100 mil habitantes',
    coeficiente_incidencia: 'Coeficiente de incidência',
    taxa: 'Taxa informada pela fonte',
    registros_na_pagina: 'Registros agregados na página',
    doses_aplicadas: 'Doses aplicadas',
    casos_confirmados: 'Casos confirmados',
    quantidade: 'Quantidade informada pela fonte',
    total: 'Total informado pela fonte'
  };
  return { valuesByState, valuesByMunicipality, metricField, metricLabel: labels[metricField] || metricField.replaceAll('_', ' ') };
}

function decorateFeatures(collection, values, maxValue, municipality = false) {
  return {
    type: 'FeatureCollection',
    features: (collection?.features || []).map(feature => {
      const code = featureCode(feature, municipality);
      const value = code ? values.get(code) : undefined;
      const hasData = Number.isFinite(value);
      const intensity = hasData && maxValue > 0 ? Math.min(1, value / maxValue) : 0;
      const codeState = municipality ? String(code || '').slice(0, 2) : code;
      const defaultName = municipality ? 'Município ' + (code || '') : ((UF[codeState] || [])[1] || 'UF ' + (codeState || ''));
      const name = feature.properties?.nome || feature.properties?.name || feature.properties?.NM_UF || feature.properties?.NM_MUN || defaultName;
      const abbreviation = UF[codeState]?.[0] || '';
      return {
        ...feature,
        properties: {
          ...(feature.properties || {}),
          __code: code || '',
          __name: name,
          __label: municipality ? name : (abbreviation || name),
          __value: hasData ? value : null,
          __hasData: hasData ? 1 : 0,
          __intensity: intensity,
          __height: hasData ? 0.4 + intensity * 0.6 : 0.4
        }
      };
    })
  };
}

function geometryBounds(features) {
  const bounds = [[Infinity, Infinity], [-Infinity, -Infinity]];
  const visit = value => {
    if (!Array.isArray(value)) return;
    if (value.length >= 2 && typeof value[0] === 'number' && typeof value[1] === 'number') {
      bounds[0][0] = Math.min(bounds[0][0], value[0]);
      bounds[0][1] = Math.min(bounds[0][1], value[1]);
      bounds[1][0] = Math.max(bounds[1][0], value[0]);
      bounds[1][1] = Math.max(bounds[1][1], value[1]);
      return;
    }
    value.forEach(visit);
  };
  (features || []).forEach(feature => visit(feature.geometry?.coordinates));
  return Number.isFinite(bounds[0][0]) ? bounds : null;
}

function ringArea(ring) {
  let area = 0;
  for (let index = 0; index < ring.length - 1; index += 1) {
    const [x1, y1] = ring[index];
    const [x2, y2] = ring[index + 1];
    area += (x1 * y2) - (x2 * y1);
  }
  return area / 2;
}

function closeRing(source) {
  if (!Array.isArray(source) || source.length < 4) return null;
  const ring = source.map(position => [...position]);
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) ring.push([...first]);
  return ring.length >= 4 ? ring : null;
}

function countryOuterRings(collection) {
  const rings = [];
  for (const feature of collection?.features || []) {
    const geometry = feature?.geometry;
    const polygons = geometry?.type === 'Polygon' ? [geometry.coordinates]
      : geometry?.type === 'MultiPolygon' ? geometry.coordinates : [];
    for (const polygon of polygons) {
      const ring = closeRing(polygon?.[0]);
      if (!ring) continue;
      // O anel externo do retângulo é anti-horário; os furos devem ser horários.
      rings.push(ringArea(ring) > 0 ? ring.reverse() : ring);
    }
  }
  return rings;
}

function createOutsideBrazilMask(country) {
  const bounds = geometryBounds(country?.features || []);
  const holes = countryOuterRings(country);
  if (!bounds || !holes.length) throw new Error('A malha nacional do IBGE não contém polígonos para recortar o mapa.');
  // Retângulo local, fora dos limites máximos da câmera, evita a costura do antimeridiano.
  const paddingLng = Math.max(9, (bounds[1][0] - bounds[0][0]) * 0.24);
  const paddingLat = Math.max(8, (bounds[1][1] - bounds[0][1]) * 0.24);
  const west = bounds[0][0] - paddingLng;
  const south = bounds[0][1] - paddingLat;
  const east = bounds[1][0] + paddingLng;
  const north = bounds[1][1] + paddingLat;
  const outerRing = [
    [west, south], [east, south], [east, north], [west, north], [west, south]
  ];
  return {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      properties: { name: 'Área externa ao Brasil' },
      geometry: { type: 'Polygon', coordinates: [outerRing, ...holes] }
    }]
  };
}

function paddedBounds(bounds, ratio = 0.018) {
  if (!bounds) return null;
  const longitudePadding = Math.max(0.55, (bounds[1][0] - bounds[0][0]) * ratio);
  const latitudePadding = Math.max(0.5, (bounds[1][1] - bounds[0][1]) * ratio);
  return [
    [bounds[0][0] - longitudePadding, bounds[0][1] - latitudePadding],
    [bounds[1][0] + longitudePadding, bounds[1][1] + latitudePadding]
  ];
}

function pointCollection(points) {
  return {
    type: 'FeatureCollection',
    features: (points || []).map(point => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [point.lng, point.lat] },
      properties: {
        id: String(point.id),
        name: String(point.name || 'Estabelecimento sem nome'),
        category: String(point.category || 'Estabelecimento de saúde'),
        city: String(point.city || 'Município não informado'),
        uf: String(point.uf || '')
      }
    }))
  };
}

function safePopupContent(title, lines) {
  const container = document.createElement('div');
  container.className = 'hd-map-popup';
  const heading = document.createElement('strong');
  heading.textContent = title;
  container.appendChild(heading);
  lines.filter(Boolean).forEach(line => {
    const item = document.createElement('div');
    item.textContent = line;
    container.appendChild(item);
  });
  return container;
}

function formatNumber(value) {
  return Number(value || 0).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
}

export default function BrazilMap3D({
  mode = 'epidemiology',
  rows = [],
  points = [],
  indicatorLabel = 'Registros agregados',
  user,
  onOpenAuth,
  filters = {},
  mapViewId,
  selectedId,
  onSelectPoint,
  full = false,
  onFallback
}) {
  const mapContainerRef = useRef(null);
  const frameRef = useRef(null);
  const mapRef = useRef(null);
  const popupRef = useRef(null);
  const municipalityRequestRef = useRef(0);
  const stateGeoRef = useRef(null);
  const municipalityGeoRef = useRef(null);
  const brazilBoundsRef = useRef(null);
  const latestRef = useRef({});
  const [mapReady, setMapReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [geoError, setGeoError] = useState('');
  const [selectedState, setSelectedState] = useState(null);
  const [selectedPlace, setSelectedPlace] = useState(null);
  const [municipalityLoading, setMunicipalityLoading] = useState(false);
  const [is3D, setIs3D] = useState(true);
  const [facilitySearch, setFacilitySearch] = useState('');
  const [mapMessage, setMapMessage] = useState('');
  const [mapStats, setMapStats] = useState({ states: 0, municipalities: 0 });

  const indicator = useMemo(() => normalizeIndicator(rows), [rows]);
  const filteredPoints = useMemo(() => {
    const term = facilitySearch.trim().toLocaleLowerCase('pt-BR');
    if (!term) return points;
    return points.filter(point => [point.name, point.category, point.city, point.uf, point.id]
      .some(value => String(value || '').toLocaleLowerCase('pt-BR').includes(term)));
  }, [points, facilitySearch]);

  latestRef.current = {
    mode, rows, points: filteredPoints, indicator, indicatorLabel, selectedId, onSelectPoint, is3D
  };

  const setLayerVisibility = useCallback((map, prefix, visible) => {
    ['3d', 'flat', 'outline', 'labels'].forEach(suffix => {
      const id = prefix + '-' + suffix;
      if (map.getLayer(id)) {
        const shouldShow = suffix === '3d' ? visible && is3D
          : suffix === 'flat' ? visible && !is3D
            : visible;
        map.setLayoutProperty(id, 'visibility', shouldShow ? 'visible' : 'none');
      }
    });
  }, [is3D]);

  const addBoundaryLayers = useCallback((map, prefix, sourceId, municipality = false) => {
    const colorExpression = [
      'case',
      ['==', ['get', '__hasData'], 1],
      ['interpolate', ['linear'], ['get', '__intensity'],
        0, '#b9d7dc', 0.35, '#69b8c2', 0.7, '#258da1', 1, '#0b526b'],
      '#d9e3e7'
    ];
    map.addLayer({
      id: prefix + '-3d', type: 'fill-extrusion', source: sourceId,
      paint: {
        'fill-extrusion-color': colorExpression,
        'fill-extrusion-height': [
          '*',
          ['get', '__height'],
          ['interpolate', ['linear'], ['zoom'],
            2.8, 450000,
            4.5, 260000,
            6.5, 55000,
            8.5, 18000,
            10, 9000
          ]
        ],
        'fill-extrusion-base': 0,
        'fill-extrusion-opacity': 1,
        'fill-extrusion-vertical-gradient': true
      }
    });
    map.addLayer({
      id: prefix + '-flat', type: 'fill', source: sourceId,
      paint: { 'fill-color': colorExpression, 'fill-opacity': 0.92 }
    });
    map.addLayer({
      id: prefix + '-outline', type: 'line', source: sourceId,
      paint: { 'line-color': '#f8fcfd', 'line-width': municipality ? 0.7 : 1.5, 'line-opacity': 0.92 }
    });
    map.addLayer({
      id: prefix + '-labels', type: 'symbol', source: sourceId,
      layout: {
        'text-field': ['get', '__label'],
        'text-size': municipality ? 10 : 12,
        'text-font': ['Open Sans Semibold', 'Arial Unicode MS Bold'],
        'text-allow-overlap': false,
        'text-ignore-placement': false
      },
      paint: { 'text-color': '#173c4b', 'text-halo-color': '#f7fbfc', 'text-halo-width': 1.1 }
    });
  }, []);

  const addFacilityLayers = useCallback((map, sourceData) => {
    if (map.getSource('facilities')) {
      map.getSource('facilities').setData(sourceData);
      return;
    }
    map.addSource('facilities', {
      type: 'geojson', data: sourceData, cluster: true,
      clusterMaxZoom: 13, clusterRadius: 48
    });
    map.addLayer({
      id: 'facility-clusters', type: 'circle', source: 'facilities',
      filter: ['has', 'point_count'],
      paint: {
        'circle-color': '#0c6078',
        'circle-radius': ['step', ['get', 'point_count'], 17, 20, 22, 100, 28, 500, 34],
        'circle-stroke-color': '#e5f5f7',
        'circle-stroke-width': 2
      }
    });
    map.addLayer({
      id: 'facility-cluster-count', type: 'symbol', source: 'facilities',
      filter: ['has', 'point_count'],
      layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-size': 11 },
      paint: { 'text-color': '#ffffff' }
    });
    map.addLayer({
      id: 'facility-points', type: 'circle', source: 'facilities',
      filter: ['!', ['has', 'point_count']],
      paint: {
        'circle-color': '#0f8298', 'circle-radius': 5,
        'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.5
      }
    });
  }, []);

  const showPopup = useCallback((map, coordinate, title, lines) => {
    const lib = window.__healthdataMapLibre;
    if (!lib?.Popup) return;
    popupRef.current?.remove();
    popupRef.current = new lib.Popup({ closeButton: true, closeOnClick: false, maxWidth: '280px', offset: 12 })
      .setLngLat(coordinate)
      .setDOMContent(safePopupContent(title, lines))
      .addTo(map);
  }, []);

  const selectState = useCallback(async (feature) => {
    const map = mapRef.current;
    if (!map || !feature) return;
    const requestId = ++municipalityRequestRef.current;
    const currentIndicator = latestRef.current.indicator || indicator;
    const code = featureCode(feature);
    if (!code || !UF[code]) return;
    const name = feature.properties?.__name || UF[code][1];
    setSelectedState({ code, name, abbreviation: UF[code][0] });
    setSelectedPlace({ type: 'state', code, name, value: currentIndicator.valuesByState.get(code) });
    setGeoError('');
    setMunicipalityLoading(true);
    setMapMessage('Carregando os municípios de ' + name + '…');
    try {
      const data = await getGeoMunicipalitiesByState(code);
      if (requestId !== municipalityRequestRef.current) return;
      const active = mapRef.current;
      if (!active) return;
      const latestIndicator = latestRef.current.indicator || currentIndicator;
      const dimension3D = latestRef.current.is3D ?? is3D;
      municipalityGeoRef.current = data;
      const municipal = decorateFeatures(data, latestIndicator.valuesByMunicipality, Math.max(1, ...latestIndicator.valuesByMunicipality.values()), true);
      const municipalityLayersExist = Boolean(active.getLayer('municipalities-3d'));
      if (active.getSource('municipalities')) {
        active.getSource('municipalities').setData(municipal);
      } else {
        active.addSource('municipalities', { type: 'geojson', data: municipal, promoteId: 'codarea' });
        addBoundaryLayers(active, 'municipalities', 'municipalities', true);
      }
      if (!municipalityLayersExist) {
        const handleMunicipalityClick = event => {
          const selected = event.features?.[0];
          if (!selected) return;
          const props = selected.properties || {};
          const municipalityCode = String(props.__code || featureCode(selected, true) || '');
          const municipalityName = props.__name || 'Município';
          const currentIndicator = latestRef.current.indicator || indicator;
          const value = currentIndicator.valuesByMunicipality.get(municipalityCode);
          setSelectedPlace({ type: 'municipality', code: municipalityCode, name: municipalityName, value });
          showPopup(active, event.lngLat.toArray(), municipalityName, [
            value === undefined ? 'Sem indicador disponível nesta consulta.' : formatNumber(value) + ' · ' + currentIndicator.metricLabel,
            'Código IBGE: ' + municipalityCode
          ]);
        };
        active.on('click', 'municipalities-3d', handleMunicipalityClick);
        active.on('click', 'municipalities-flat', handleMunicipalityClick);
      }
      active.setLayoutProperty('states-3d', 'visibility', 'none');
      active.setLayoutProperty('states-flat', 'visibility', 'none');
      active.setLayoutProperty('municipalities-3d', 'visibility', dimension3D ? 'visible' : 'none');
      active.setLayoutProperty('municipalities-flat', 'visibility', dimension3D ? 'none' : 'visible');
      active.setLayoutProperty('municipalities-outline', 'visibility', 'visible');
      active.setLayoutProperty('municipalities-labels', 'visibility', 'visible');
      setMapStats(stats => ({ ...stats, municipalities: municipal.features.length }));
      const bounds = geometryBounds([feature]);
      if (bounds) active.fitBounds(bounds, { padding: { top: 78, right: 68, bottom: 78, left: 68 }, duration: 900, maxZoom: 7.5, pitch: dimension3D ? 58 : 0, bearing: -12 });
      setMapMessage(municipal.features.length.toLocaleString('pt-BR') + ' municípios carregados do IBGE.');
    } catch (error) {
      if (requestId !== municipalityRequestRef.current) return;
      const active = mapRef.current;
      if (active) {
        const dimension3D = latestRef.current.is3D ?? is3D;
        if (active.getLayer('states-3d')) active.setLayoutProperty('states-3d', 'visibility', dimension3D ? 'visible' : 'none');
        if (active.getLayer('states-flat')) active.setLayoutProperty('states-flat', 'visibility', dimension3D ? 'none' : 'visible');
        if (active.getLayer('states-outline')) active.setLayoutProperty('states-outline', 'visibility', 'visible');
        if (active.getLayer('states-labels')) active.setLayoutProperty('states-labels', 'visibility', 'visible');
      }
      setGeoError(error.message || 'Não foi possível carregar a malha municipal.');
      setMapMessage('');
      setSelectedState(null);
      setSelectedPlace(null);
    } finally {
      if (requestId === municipalityRequestRef.current) setMunicipalityLoading(false);
    }
  }, [indicator, addBoundaryLayers, is3D, showPopup]);

  const showBrazil = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    municipalityRequestRef.current += 1;
    setMunicipalityLoading(false);
    setSelectedState(null);
    setSelectedPlace(null);
    setGeoError('');
    setMapMessage('Visão nacional do Brasil.');
    if (map.getLayer('municipalities-3d')) {
      ['3d', 'flat', 'outline', 'labels'].forEach(suffix => {
        const id = 'municipalities-' + suffix;
        if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'none');
      });
    }
    if (map.getLayer('states-3d')) map.setLayoutProperty('states-3d', 'visibility', is3D ? 'visible' : 'none');
    if (map.getLayer('states-flat')) map.setLayoutProperty('states-flat', 'visibility', is3D ? 'none' : 'visible');
    if (map.getLayer('states-outline')) map.setLayoutProperty('states-outline', 'visibility', 'visible');
    if (map.getLayer('states-labels')) map.setLayoutProperty('states-labels', 'visibility', 'visible');
    const bounds = brazilBoundsRef.current;
    if (bounds) map.fitBounds(bounds, {
      padding: { top: 72, right: 72, bottom: 72, left: 72 },
      duration: 850,
      maxZoom: 4.4,
      pitch: is3D ? 58 : 0,
      bearing: -12
    });
  }, [is3D]);

  const toggleDimension = useCallback(() => {
    const next = !is3D;
    setIs3D(next);
    const map = mapRef.current;
    if (!map) return;
    const prefix = selectedState ? 'municipalities' : 'states';
    if (map.getLayer(prefix + '-3d')) map.setLayoutProperty(prefix + '-3d', 'visibility', next ? 'visible' : 'none');
    if (map.getLayer(prefix + '-flat')) map.setLayoutProperty(prefix + '-flat', 'visibility', next ? 'none' : 'visible');
    map.easeTo({ pitch: next ? 58 : 0, duration: 650 });
  }, [is3D, selectedState]);

  useEffect(() => {
    let disposed = false;
    let map;
    const initialize = async () => {
      setLoading(true);
      setGeoError('');
      try {
        const lib = await loadMapLibre();
        if (disposed) return;
        if (!lib.Map || (lib.supported && !lib.supported({ failIfMajorPerformanceCaveat: false }))) {
          onFallback?.();
          throw new Error('Este navegador não disponibiliza WebGL2 para renderizar o mapa 3D.');
        }
        window.__healthdataMapLibre = lib;
        map = new lib.Map({
          container: mapContainerRef.current,
          style: {
            version: 8,
            sources: {},
            glyphs: 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf',
            layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#edf3f4' } }]
          },
          center: [-51.9, -14.2],
          zoom: 3.5,
          minZoom: 2.8,
          maxZoom: 10.5,
          pitch: 58,
          bearing: -12,
          maxPitch: 60,
          centerClampedToGround: false,
          canvasContextAttributes: { antialias: true },
          maxBounds: [[-76, -37], [-31, 8]],
          renderWorldCopies: false,
          attributionControl: false,
          fadeDuration: 120
        });
        mapRef.current = map;
        map.addControl(new lib.NavigationControl({ visualizePitch: true }), 'top-right');
        map.addControl(new lib.ScaleControl({ maxWidth: 100, unit: 'metric' }), 'bottom-left');
        map.addControl(new lib.AttributionControl({ compact: true, customAttribution: 'Malhas territoriais: IBGE' }), 'bottom-right');

        map.on('load', async () => {
          if (disposed) return;
          try {
            const [states, country] = await Promise.all([getGeoStates(), getGeoBrazil()]);
            if (disposed || !mapRef.current) return;
            const countryBounds = geometryBounds(country.features);
            if (!countryBounds) throw new Error('O IBGE não forneceu limites nacionais válidos para o Brasil.');
            const navigationBounds = paddedBounds(countryBounds);
            brazilBoundsRef.current = countryBounds;
            map.setMaxBounds(navigationBounds);
            map.setLight?.({
              anchor: 'viewport',
              color: '#ffffff',
              intensity: 0.68,
              position: [1.5, 90, 35]
            });
            const index = mode === 'epidemiology' ? normalizeIndicator(latestRef.current.rows || []) : {
              valuesByState: new Map(),
              valuesByMunicipality: new Map(),
              metricField: 'establishments',
              metricLabel: 'Estabelecimentos com coordenadas nesta consulta'
            };
            const stateValues = index.valuesByState;
            if (mode === 'facilities') {
              (latestRef.current.points || []).forEach(point => {
                const code = ufCode(point.uf);
                if (code) stateValues.set(code, (stateValues.get(code) || 0) + 1);
              });
            }
            const stateGeo = decorateFeatures(states, stateValues, Math.max(1, ...stateValues.values()), false);
            map.addSource('states', { type: 'geojson', data: stateGeo });
            stateGeoRef.current = states;
            addBoundaryLayers(map, 'states', 'states', false);
            map.setLayoutProperty('states-flat', 'visibility', 'none');
            map.setLayoutProperty('states-labels', 'visibility', 'visible');

            if (mode === 'facilities') addFacilityLayers(map, pointCollection(latestRef.current.points || []));
            map.on('click', 'states-3d', event => {
              const feature = event.features?.[0];
              if (feature) selectState(feature);
            });
            map.on('click', 'states-flat', event => {
              const feature = event.features?.[0];
              if (feature) selectState(feature);
            });
            map.on('click', 'facility-clusters', event => {
              const feature = event.features?.[0];
              if (!feature) return;
              const clusterId = feature.properties.cluster_id;
              map.getSource('facilities').getClusterExpansionZoom(clusterId, (error, zoom) => {
                if (!error) map.easeTo({ center: feature.geometry.coordinates, zoom: zoom + 0.35, duration: 550 });
              });
            });
            map.on('click', 'facility-points', event => {
              const feature = event.features?.[0];
              if (!feature) return;
              const props = feature.properties || {};
              const coordinate = feature.geometry.coordinates.slice();
              const point = (latestRef.current.points || []).find(item => String(item.id) === String(props.id));
              showPopup(map, coordinate, props.name || 'Estabelecimento', [
                props.category || 'Estabelecimento de saúde',
                (props.city || 'Município não informado') + (props.uf ? ' · ' + props.uf : ''),
                'CNES: ' + String(props.id || 'não informado')
              ]);
              latestRef.current.onSelectPoint?.(props.id);
              if (point) setSelectedPlace({ type: 'facility', name: point.name, code: point.id, value: null });
            });
            map.addSource('brazil-country', { type: 'geojson', data: country });
            map.addSource('brazil-outside-mask', { type: 'geojson', data: createOutsideBrazilMask(country) });
            // A máscara fica acima das camadas de dados para esconder qualquer feição fora do país.
            map.addLayer({
              id: 'brazil-outside-mask-layer',
              type: 'fill',
              source: 'brazil-outside-mask',
              paint: { 'fill-color': '#cbd7da', 'fill-opacity': 0.98 }
            });
            map.addLayer({
              id: 'brazil-country-outline',
              type: 'line',
              source: 'brazil-country',
              paint: { 'line-color': '#0b526b', 'line-width': 2.8, 'line-opacity': 1 }
            });
            map.fitBounds(countryBounds, {
              padding: { top: 74, right: 74, bottom: 74, left: 74 },
              duration: 0,
              maxZoom: 4.4,
              pitch: 58,
              bearing: -12
            });
            setMapStats({ states: stateGeo.features.length, municipalities: 0 });
            setMapReady(true);
            setLoading(false);
          } catch (error) {
            if (!disposed) {
              setGeoError(error.message || 'Não foi possível carregar as malhas do IBGE.');
              setLoading(false);
            }
          }
        });
      } catch (error) {
        if (!disposed) {
          onFallback?.();
          setGeoError(error.message || 'Não foi possível iniciar o motor de mapas 3D.');
          setLoading(false);
        }
      }
    };
    initialize();
    return () => {
      disposed = true;
      municipalityRequestRef.current += 1;
      popupRef.current?.remove();
      map?.remove();
      mapRef.current = null;
      setMapReady(false);
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || mode !== 'facilities') return;
    const source = map.getSource('facilities');
    if (source) source.setData(pointCollection(filteredPoints));
  }, [filteredPoints, mapReady, mode]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const stateSource = map.getSource('states');
    if (mode === 'facilities') {
      const values = new Map();
      filteredPoints.forEach(point => {
        const code = ufCode(point.uf);
        if (code) values.set(code, (values.get(code) || 0) + 1);
      });
      if (stateSource && stateGeoRef.current) stateSource.setData(decorateFeatures(
        stateGeoRef.current, values, Math.max(1, ...values.values()), false
      ));
    } else {
      if (stateSource && stateGeoRef.current) stateSource.setData(decorateFeatures(
        stateGeoRef.current,
        indicator.valuesByState,
        Math.max(1, ...indicator.valuesByState.values()),
        false
      ));
      const municipalitySource = map.getSource('municipalities');
      if (municipalitySource && municipalityGeoRef.current) municipalitySource.setData(decorateFeatures(
        municipalityGeoRef.current,
        indicator.valuesByMunicipality,
        Math.max(1, ...indicator.valuesByMunicipality.values()),
        true
      ));
    }
  }, [indicator, filteredPoints, mapReady, mode]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !selectedState || mode !== 'facilities') return;
    const source = map.getSource('facilities');
    if (!source) return;
    const statePoints = filteredPoints.filter(point => ufCode(point.uf) === selectedState.code);
    source.setData(pointCollection(statePoints));
  }, [selectedState, filteredPoints, mapReady, mode]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const selected = selectedId ? filteredPoints.find(point => String(point.id) === String(selectedId)) : null;
    if (selected) map.flyTo({ center: [selected.lng, selected.lat], zoom: 12.2, duration: 700 });
  }, [selectedId, filteredPoints, mapReady]);

  useEffect(() => {
    if (!mapReady || !mapViewId || !user?.id || !supabase || !mapRef.current) return;
    let active = true;
    supabase.from('saved_map_views')
      .select('center_lat,center_lng,zoom')
      .eq('user_id', user.id)
      .eq('id', mapViewId)
      .maybeSingle()
      .then(({ data }) => {
        if (!active || !data || !mapRef.current) return;
        mapRef.current.jumpTo({
          center: [Number(data.center_lng), Number(data.center_lat)],
          zoom: Number(data.zoom) || 3.25,
          pitch: 58
        });
      });
    return () => { active = false; };
  }, [mapReady, mapViewId, user?.id]);

  const saveView = async () => {
    const map = mapRef.current;
    if (!user) { onOpenAuth?.(); return; }
    if (!supabase || !map) { setMapMessage('Não foi possível conectar ao serviço de salvamento.'); return; }
    const name = window.prompt('Nome desta visualização do mapa:', 'Minha visualização 3D');
    if (!name?.trim()) return;
    const center = map.getCenter();
    const { error } = await supabase.from('saved_map_views').insert({
      user_id: user.id,
      name: name.trim().slice(0, 120),
      center_lat: center.lat,
      center_lng: center.lng,
      zoom: map.getZoom(),
      layers: [{ key: 'map-3d', enabled: is3D }],
      filters
    });
    setMapMessage(error ? 'Não foi possível salvar a visualização.' : 'Visualização salva na sua conta.');
  };

  const visibleFacilityCount = mode === 'facilities' ? filteredPoints.length : 0;
  const metricValue = selectedPlace?.value;
  const modeTitle = mode === 'facilities' ? 'Rede de saúde' : 'Indicadores epidemiológicos';
  const selectedHeading = selectedPlace?.name || selectedState?.name;
  const legendTitle = mode === 'facilities' ? 'Unidades georreferenciadas' : (indicator.metricLabel || indicatorLabel);

  return (
    <section className={'hd-map3d-card' + (full ? ' hd-map3d-full' : '')}>
      <div className="hd-map3d-toolbar">
        <div className="hd-map3d-context">
          <span className="hd-map3d-kicker"><MapPinned size={14} /> MAPA TERRITORIAL 3D</span>
          <strong>{selectedState ? selectedState.name + ' · ' + selectedState.abbreviation : 'Brasil'}</strong>
          <small>{modeTitle} · {mode === 'facilities' ? visibleFacilityCount.toLocaleString('pt-BR') + ' unidades com coordenadas nesta página' : legendTitle}</small>
        </div>
        <div className="hd-map3d-actions">
          {selectedState && <button type="button" onClick={showBrazil}><ArrowLeft size={14} /> Brasil</button>}
          <button type="button" onClick={toggleDimension}><Layers3 size={14} /> {is3D ? 'Visão 2D' : 'Ativar 3D'}</button>
          {mode === 'facilities' && <button type="button" onClick={saveView}>Salvar vista</button>}
          <button type="button" onClick={() => frameRef.current?.requestFullscreen?.()} title="Tela cheia"><Maximize2 size={14} /> Tela cheia</button>
        </div>
      </div>
      {mode === 'facilities' && <div className="hd-map3d-search">
        <label><Search size={15} /><input value={facilitySearch} onChange={event => setFacilitySearch(event.target.value)} placeholder="Buscar unidade, município, tipo ou CNES…" aria-label="Buscar estabelecimento no mapa" /></label>
        <span><Building2 size={13} /> {visibleFacilityCount.toLocaleString('pt-BR')} pontos na consulta</span>
      </div>}
      <div ref={frameRef} className="hd-map3d-frame">
        <div ref={mapContainerRef} className="hd-map3d-canvas" aria-label="Mapa tridimensional do Brasil, selecione um estado ou município" />
        {loading && <div className="hd-map3d-overlay"><span className="spinner-border" /><b>Preparando o mapa do Brasil…</b><small>Carregando as malhas territoriais oficiais do IBGE.</small></div>}
        {municipalityLoading && <div className="hd-map3d-loading-chip"><span className="spinner-border spinner-border-sm" /> Carregando municípios…</div>}
        {geoError && <div className="hd-map3d-error" role="alert"><ShieldCheck size={16} /> {geoError}</div>}
        {selectedPlace && <div className="hd-map3d-selection">
          <span>{selectedPlace.type === 'state' ? 'UNIDADE DA FEDERAÇÃO' : selectedPlace.type === 'facility' ? 'ESTABELECIMENTO' : 'MUNICÍPIO'}</span>
          <strong>{selectedPlace.name}</strong>
          {metricValue !== undefined && metricValue !== null && <small>{formatNumber(metricValue)} · {legendTitle}</small>}
          {selectedPlace.type === 'municipality' && selectedPlace.value == null && <small>Sem indicador disponível nesta consulta.</small>}
        </div>}
        <div className="hd-map3d-legend">
          <b>{mode === 'facilities' ? 'Rede consultada' : legendTitle}</b>
          <span><i className="hd-legend-dot hd-legend-low" /> Menor valor</span>
          <span><i className="hd-legend-dot hd-legend-high" /> Maior valor</span>
          <small>Altura vertical exagerada para leitura dos dados e ajustada ao zoom; não representa relevo ou altitude física. {mode === 'facilities' ? 'O indicador considera somente os pontos desta consulta.' : 'Os valores representam apenas a página consultada e não são taxas populacionais sem denominador.'}</small>
        </div>
      </div>
      <div className="hd-map3d-footer">
        <span>{mapStats.states} UFs · {mapStats.municipalities ? mapStats.municipalities.toLocaleString('pt-BR') + ' municípios na UF' : 'Selecione um estado para detalhar municípios'}</span>
        <span>Malha nacional e limites estaduais: IBGE · Renderização 3D: MapLibre GL JS {MAPLIBRE_VERSION}</span>
      </div>
      {mapMessage && <div className="hd-map3d-message" role="status">{mapMessage}</div>}
      {!rows.length && mode === 'epidemiology' && <div className="hd-map3d-empty"><Activity size={16} /> Consulte uma base epidemiológica para carregar os indicadores no mapa.</div>}
    </section>
  );
}
