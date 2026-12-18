import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GeoJSON, MapContainer, ZoomControl, useMap } from 'react-leaflet';
import L from 'leaflet';
import {
  AlertCircle, ArrowDown, ArrowUp, Compass, Focus, Globe2,
  LoaderCircle, MapPinned, Search, X
} from 'lucide-react';
import { getGeoStateMunicipalities, searchGeoPlaces } from '../../api.js';
import { stateCodeFromFeature, UF_TABLE } from '../../geo3d/territories.js';
import {
  enrichMunicipalityResult, findExactRegion, findExactState, matchRegionSuggestions, matchStateSuggestions, regionForUf
} from './territorySearch.js';
import { aggregateRegionTotals, municipalityValue } from './territoryScope.js';
import { formatNumber } from '../../lib/data.js';
import { quantileLegendRanges } from './mapScale.js';

const noValue = value => value === null || value === undefined || value === '' || !Number.isFinite(Number(value));
const REGIONS = ['Norte', 'Nordeste', 'Centro-Oeste', 'Sudeste', 'Sul'];
const isGeoSearchTerm = value => {
  const term = String(value || '').trim();
  return /^\d{6,7}$/.test(term)
    || term.length >= 3
    || UF_TABLE.some(state => state.sigla === term.toUpperCase());
};

const stateForMunicipality = code => UF_TABLE.find(item => item.code === String(code || '').slice(0, 2));
const territoryCode = feature => {
  const props = feature?.properties || {};
  return String(props.codarea ?? props.CD_MUN ?? props.cd_mun ?? props.CD_UF ?? props.cd_uf ?? props.code ?? feature?.id ?? '');
};
const territoryName = feature => {
  const props = feature?.properties || {};
  const raw = props.nome || props.name || props.NM_MUN || props.NM_UF;
  const stateCode = stateCodeFromFeature(feature);
  const state = UF_TABLE.find(item => item.code === stateCode);
  if (state && (!raw || raw === state.sigla || raw === state.code)) return state.nome;
  return raw || 'Território sem nome';
};
const asFeatureCollection = features => ({ type: 'FeatureCollection', features: features || [] });

function colorForValue(value, breaks) {
  if (noValue(value)) return '#dce7ed';
  const [low = 0, middle = 0, upper = 0] = breaks || [];
  const numeric = Number(value);
  if (numeric <= low) return '#d5edf0';
  if (numeric <= middle) return '#9bd4dc';
  if (numeric <= upper) return '#56adbd';
  return '#12677f';
}

function MapResizeHandler() {
  const map = useMap();
  useEffect(() => {
    const container = map.getContainer();
    if (typeof ResizeObserver === 'undefined') {
      const frame = window.requestAnimationFrame(() => map.invalidateSize({ pan: false }));
      return () => window.cancelAnimationFrame(frame);
    }
    const observer = new ResizeObserver(() => map.invalidateSize({ pan: false, debounceMoveend: true }));
    observer.observe(container);
    return () => observer.disconnect();
  }, [map]);
  return null;
}

function FitGeoFeature({ feature, fallbackFeatures = [], level = 'country' }) {
  const map = useMap();
  const lastFitKey = useRef('');
  useEffect(() => {
    const geometry = feature || (fallbackFeatures.length ? asFeatureCollection(fallbackFeatures) : null);
    if (!geometry) return undefined;
    const bounds = L.geoJSON(geometry).getBounds();
    if (!bounds.isValid()) return undefined;
    const key = `${level}:${bounds.toBBoxString()}`;
    if (lastFitKey.current === key) return undefined;
    lastFitKey.current = key;
    const maxZoom = level === 'municipality' ? 12 : level === 'state' ? 8 : 5;
    map.fitBounds(bounds, { padding: [34, 34], maxZoom, animate: false });
    const frame = window.requestAnimationFrame(() => map.invalidateSize({ pan: false }));
    return () => window.cancelAnimationFrame(frame);
  }, [feature, fallbackFeatures, level, map]);
  return null;
}

function MapFocusControls({ selectedFeature, countryFeatures, level }) {
  const map = useMap();
  const controlsRef = useRef(null);
  useEffect(() => {
    if (!controlsRef.current) return undefined;
    L.DomEvent.disableClickPropagation(controlsRef.current);
    L.DomEvent.disableScrollPropagation(controlsRef.current);
    return undefined;
  }, []);
  const fit = useCallback((geometry, maxZoom) => {
    if (!geometry) return;
    const bounds = L.geoJSON(geometry).getBounds();
    if (bounds.isValid()) map.fitBounds(bounds, { padding: [36, 36], maxZoom, animate: true, duration: 0.55 });
  }, [map]);

  return <>
    <ZoomControl position="topright" />
    <div ref={controlsRef} className="epidemiology-map-actions" role="group" aria-label="Controles de enquadramento do mapa">
      <button type="button" onClick={() => fit(selectedFeature || asFeatureCollection(countryFeatures), level === 'municipality' ? 12 : level === 'state' ? 8 : 5)} title="Enquadrar território selecionado">
        <Focus size={15} /><span>Enquadrar</span>
      </button>
      <button type="button" onClick={() => fit(asFeatureCollection(countryFeatures), 5)} title="Voltar à visão do Brasil">
        <Globe2 size={15} /><span>Brasil</span>
      </button>
    </div>
  </>;
}

export default function EpidemiologicalMap2D({
  geojson, totals = new Map(), municipalityTotals = new Map(), maxValue = 1,
  municipalityMaxValue = maxValue, stateScaleBreaks = [0, 0, 0, 0], municipalityScaleBreaks = stateScaleBreaks,
  unitLabel = 'registros', onTerritorySelect, selectionResetKey = 0, selectedTerritory = null,
  dataLoading = false, comparisonFeatures = []
}) {
  const [selectedRegion, setSelectedRegion] = useState('');
  const [selectedState, setSelectedState] = useState('');
  const selectedStateRef = useRef(selectedState);
  selectedStateRef.current = selectedState;
  const [municipalities, setMunicipalities] = useState(null);
  const [selectedMunicipality, setSelectedMunicipality] = useState(null);
  const [search, setSearch] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeSearchIndex, setActiveSearchIndex] = useState(-1);
  const [loadingMunicipalities, setLoadingMunicipalities] = useState(false);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchNotice, setSearchNotice] = useState('');
  const [error, setError] = useState('');
  const requestId = useRef(0);
  const searchSequence = useRef(0);
  const searchTimer = useRef(null);
  const searchController = useRef(null);
  const latestMapState = useRef(null);

  const selectedStateInfo = UF_TABLE.find(item => item.code === selectedState);
  const selectedRegionForState = selectedStateInfo ? regionForUf(selectedStateInfo.sigla) : '';

  const selectedStateFeature = useMemo(() => (
    selectedState
      ? (geojson?.features || []).find(feature => stateCodeFromFeature(feature) === selectedState) || null
      : null
  ), [geojson, selectedState]);

  const selectedMunicipalityFeature = useMemo(() => {
    if (!selectedMunicipality) return null;
    return (municipalities?.features || []).find(feature => territoryCode(feature) === selectedMunicipality.code)
      || selectedMunicipality.feature
      || null;
  }, [municipalities, selectedMunicipality]);

  const municipalityCache = useRef(new Map());

  useEffect(() => {
    requestId.current += 1;
    searchSequence.current += 1;
    searchController.current?.abort();
    searchController.current = null;
    if (searchTimer.current) window.clearTimeout(searchTimer.current);
    searchTimer.current = null;
    setSelectedRegion('');
    setSelectedState('');
    setSelectedMunicipality(null);
    setMunicipalities(null);
    setSearch('');
    setSearchResults([]);
    setSearchOpen(false);
    setSearchLoading(false);
    setSearchNotice('');
    setLoadingMunicipalities(false);
    setError('');
  }, [selectionResetKey]);

  // A seleção territorial do componente pai é a referência compartilhada da tela.
  // O estado local abaixo existe apenas para controlar busca, foco e geometria do mapa.
  useEffect(() => {
    if (!selectedTerritory) {
      setSelectedRegion('');
      setSelectedState('');
      setSelectedMunicipality(null);
      setMunicipalities(null);
      setLoadingMunicipalities(false);
      setSearch('');
      return;
    }
    if (selectedTerritory.level === 'region') {
      setSelectedRegion(selectedTerritory.code || selectedTerritory.name || '');
      setSelectedState('');
      setSelectedMunicipality(null);
      setLoadingMunicipalities(false);
      setSearch(selectedTerritory.name || '');
      return;
    }
    const stateInfo = selectedTerritory.uf
      ? UF_TABLE.find(item => item.sigla === String(selectedTerritory.uf).toUpperCase())
      : UF_TABLE.find(item => item.code === String(selectedTerritory.code || ''));
    if (!stateInfo) return;
    setSelectedState(stateInfo.code);
    setSelectedRegion(regionForUf(stateInfo.sigla));
    if (selectedTerritory.level === 'municipality') {
      setSelectedMunicipality(current => current?.code === String(selectedTerritory.code)
        ? current
        : { code: String(selectedTerritory.code), name: selectedTerritory.name || '', uf: stateInfo.sigla, region: regionForUf(stateInfo.sigla) });
      setSearch(selectedTerritory.name || '');
    } else {
      setSelectedMunicipality(null);
      setSearch(selectedTerritory.name || stateInfo.nome);
    }
    if (selectedStateRef.current !== stateInfo.code) {
      const cached = municipalityCache.current.get(stateInfo.code);
      if (cached) setMunicipalities(cached);
      else {
        const sequence = ++requestId.current;
        setLoadingMunicipalities(true);
        getGeoStateMunicipalities(stateInfo.code).then(collection => {
          if (sequence !== requestId.current) return;
          municipalityCache.current.set(stateInfo.code, collection);
          setMunicipalities(collection);
        }).catch(reason => {
          if (sequence === requestId.current) setError(reason.message || 'Não foi possível carregar os municípios do IBGE.');
        }).finally(() => {
          if (sequence === requestId.current) setLoadingMunicipalities(false);
        });
      }
    }
  }, [selectedTerritory]);

  const loadState = useCallback(async (stateCode, stateName = '') => {
    const sequence = ++requestId.current;
    searchSequence.current += 1;
    searchController.current?.abort();
    searchController.current = null;
    if (searchTimer.current) window.clearTimeout(searchTimer.current);
    searchTimer.current = null;
    const stateInfo = UF_TABLE.find(item => item.code === stateCode);
    if (!stateInfo) return;
    setSelectedState(stateCode);
    if (stateName) setSearch(stateName);
    setSearchOpen(false);
    setSelectedRegion(regionForUf(stateInfo.sigla));
    setSelectedMunicipality(null);
    setSearchResults([]);
    setSearchNotice('');
    setError('');
    onTerritorySelect?.({
      level: 'state', code: stateInfo.code, uf: stateInfo.sigla, name: stateInfo.nome,
      region: regionForUf(stateInfo.sigla), hasData: totals.has(stateCode), records: totals.get(stateCode)
    });

    const cached = municipalityCache.current.get(stateCode);
    if (cached) {
      setMunicipalities(cached);
      setLoadingMunicipalities(false);
      return;
    }

    setMunicipalities(null);
    setLoadingMunicipalities(true);
    try {
      const collection = await getGeoStateMunicipalities(stateCode);
      if (sequence !== requestId.current) return;
      if (collection?.type !== 'FeatureCollection' || !Array.isArray(collection.features) || !collection.features.length) {
        throw new Error('O IBGE não retornou a malha municipal desta Unidade da Federação.');
      }
      municipalityCache.current.set(stateCode, collection);
      setMunicipalities(collection);
    } catch (reason) {
      if (sequence === requestId.current) setError(reason.message || 'Não foi possível carregar os municípios do IBGE.');
    } finally {
      if (sequence === requestId.current) setLoadingMunicipalities(false);
    }
  }, [onTerritorySelect, totals]);

  const clearSelection = useCallback(() => {
    requestId.current += 1;
    searchSequence.current += 1;
    searchController.current?.abort();
    searchController.current = null;
    if (searchTimer.current) window.clearTimeout(searchTimer.current);
    searchTimer.current = null;
    setSelectedState('');
    setSelectedRegion('');
    setSelectedMunicipality(null);
    setMunicipalities(null);
    setSearchResults([]);
    setSearch('');
    setSearchOpen(false);
    setSearchNotice('');
    setSearchLoading(false);
    setError('');
    setLoadingMunicipalities(false);
    onTerritorySelect?.({ level: 'country', code: 'BR', name: 'Brasil inteiro' });
  }, [onTerritorySelect]);

  const chooseMunicipality = useCallback(async rawResult => {
    const result = enrichMunicipalityResult(rawResult);
    if (!/^\d{6,7}$/.test(result.code)) {
      setError('O resultado não possui um código municipal válido do IBGE.');
      return;
    }
    searchSequence.current += 1;
    searchController.current?.abort();
    searchController.current = null;
    if (searchTimer.current) window.clearTimeout(searchTimer.current);
    searchTimer.current = null;
    const sequence = ++requestId.current;
    const municipalityState = stateForMunicipality(result.code);
    const stateCode = municipalityState?.code || result.code.slice(0, 2);
    setSearch(result.name);
    setSearchOpen(false);
    setSearchResults([]);
    setSearchNotice('');
    setSelectedRegion(regionForUf(municipalityState?.sigla || result.uf));
    setSelectedState(stateCode);
    setSelectedMunicipality(null);
    setError('');
    setLoadingMunicipalities(true);
    try {
      const collection = municipalityCache.current.get(stateCode) || await getGeoStateMunicipalities(stateCode);
      if (sequence !== requestId.current) return;
      const matches = (collection?.features || []).filter(item => {
        const code = territoryCode(item);
        return result.code.length === 7 ? code === result.code : code.startsWith(result.code);
      });
      const feature = matches.length === 1 ? matches[0] : null;
      if (result.code.length === 6 && matches.length > 1) {
        throw new Error(`O código municipal ${result.code} corresponde a mais de uma malha do IBGE. Pesquise pelo nome ou pelo código oficial de sete dígitos.`);
      }
      if (!feature) throw new Error(`A malha de ${result.name} não foi localizada no retorno do IBGE.`);
      municipalityCache.current.set(stateCode, collection);
      setMunicipalities(collection);
      const selected = { ...result, code: territoryCode(feature), feature };
      setSelectedMunicipality(selected);
      onTerritorySelect?.({
        level: 'municipality', code: selected.code, name: result.name,
        uf: municipalityState?.sigla || result.uf || '', region: result.region,
        hasData: municipalityValue(municipalityTotals, selected.code) !== null, records: municipalityValue(municipalityTotals, selected.code)
      });
    } catch (reason) {
      if (sequence === requestId.current) setError(reason.message || 'Não foi possível localizar a malha municipal.');
    } finally {
      if (sequence === requestId.current) setLoadingMunicipalities(false);
    }
  }, [onTerritorySelect, municipalityTotals]);

  const chooseRegion = useCallback(region => {
    requestId.current += 1;
    searchSequence.current += 1;
    searchController.current?.abort();
    searchController.current = null;
    if (searchTimer.current) window.clearTimeout(searchTimer.current);
    searchTimer.current = null;
    setSelectedRegion(region);
    setSelectedState('');
    setSelectedMunicipality(null);
    setMunicipalities(null);
    setSearchResults([]);
    setSearchOpen(false);
    setSearchLoading(false);
    setLoadingMunicipalities(false);
    setSearchNotice('');
    setError('');
    setSearch(region || '');
    const aggregation = region ? aggregateRegionTotals(region, UF_TABLE, totals) : null;
    onTerritorySelect?.(region
      ? { level: 'region', code: region, name: region, ...aggregation }
      : { level: 'country', code: 'BR', name: 'Brasil inteiro' });
  }, [onTerritorySelect, totals]);

  const chooseSearchResult = useCallback(result => {
    if (result.type === 'region') {
      chooseRegion(result.region || result.code);
      return;
    }
    if (result.type === 'state') {
      const state = UF_TABLE.find(item => item.code === result.code);
      if (!state) return;
      loadState(state.code, state.nome);
      return;
    }
    chooseMunicipality(result);
  }, [chooseMunicipality, chooseRegion, loadState]);

  const applySearchResults = useCallback((response, term) => {
    const places = (response?.results || []).map(enrichMunicipalityResult);
    const regions = matchRegionSuggestions(term);
    const states = matchStateSuggestions(term);
    return [...regions, ...states, ...places].filter((item, index, list) =>
      list.findIndex(other => `${other.type}:${other.code}` === `${item.type}:${item.code}`) === index
    ).slice(0, 12);
  }, []);

  const runSearch = async () => {
    const term = search.trim();
    if (!isGeoSearchTerm(term) || searchLoading) return;
    const exactRegion = findExactRegion(term);
    if (exactRegion) {
      chooseRegion(exactRegion);
      return;
    }
    const exactState = findExactState(term);
    if (exactState) {
      chooseSearchResult({ type: 'state', code: exactState.code });
      return;
    }
    if (searchOpen && searchResults.length) {
      if (activeSearchIndex >= 0) {
        chooseSearchResult(searchResults[activeSearchIndex]);
        return;
      }
      setSearchNotice('Encontramos mais de uma opção. Selecione uma localidade na lista para confirmar o município e o código IBGE.');
      return;
    }
    const sequence = ++searchSequence.current;
    searchController.current?.abort();
    const currentSearch = new AbortController();
    searchController.current = currentSearch;
    if (searchTimer.current) window.clearTimeout(searchTimer.current);
    searchTimer.current = null;
    setError('');
    setSearchNotice('');
    setSearchOpen(true);
    setSearchLoading(true);
    try {
      const response = await searchGeoPlaces(term, { signal: currentSearch.signal });
      if (sequence !== searchSequence.current) return;
      const results = applySearchResults(response, term);
      setSearchResults(results);
      setActiveSearchIndex(-1);
      if (!results.length) setSearchNotice('Nenhum município, estado ou região encontrado. Tente outro nome ou código IBGE.');
    } catch (reason) {
      if (sequence === searchSequence.current && reason.name !== 'AbortError') setSearchNotice(reason.message || 'A busca territorial do IBGE está indisponível.');
    } finally {
      if (sequence === searchSequence.current) {
        searchController.current = null;
        setSearchLoading(false);
      }
    }
  };

  useEffect(() => {
    const sequence = ++searchSequence.current;
    const term = search.trim();
    searchController.current?.abort();
    searchController.current = null;
    if (!searchOpen || !isGeoSearchTerm(term)) {
      setSearchResults([]);
      setSearchNotice('');
      setSearchLoading(false);
      return undefined;
    }

    const timer = window.setTimeout(() => {
      const currentSearch = new AbortController();
      searchController.current = currentSearch;
      setSearchLoading(true);
      setSearchNotice('');
      searchGeoPlaces(term, { signal: currentSearch.signal }).then(response => {
        if (sequence !== searchSequence.current) return;
        const results = applySearchResults(response, term);
        setSearchResults(results);
        setActiveSearchIndex(-1);
        if (!results.length) setSearchNotice('Nenhum município, estado ou região encontrado. Tente outro nome ou código IBGE.');
      }).catch(reason => {
        if (sequence === searchSequence.current && reason.name !== 'AbortError') {
          const fallback = [...matchRegionSuggestions(term), ...matchStateSuggestions(term)];
          setSearchResults(fallback);
          setSearchNotice(fallback.length ? '' : (reason.message || 'Não foi possível consultar as localidades.'));
        }
      }).finally(() => {
        if (sequence === searchSequence.current) {
          searchController.current = null;
          setSearchLoading(false);
        }
      });
    }, 320);
    searchTimer.current = timer;

    return () => {
      window.clearTimeout(timer);
      searchController.current?.abort();
      if (searchTimer.current === timer) searchTimer.current = null;
    };
  }, [search, searchOpen, applySearchResults]);

  const allFeatures = useMemo(() => comparisonFeatures?.length
    ? comparisonFeatures
    : selectedState
      ? municipalities?.features || [selectedStateFeature].filter(Boolean)
      : geojson?.features || [], [comparisonFeatures, selectedState, municipalities, selectedStateFeature, geojson]);

  const features = useMemo(() => {
    if (!selectedRegion || selectedState) return allFeatures;
    return allFeatures.filter(feature => {
      const state = UF_TABLE.find(item => item.code === stateCodeFromFeature(feature));
      return Boolean(state && regionForUf(state.sigla) === selectedRegion);
    });
  }, [selectedRegion, selectedState, allFeatures]);

  const regionAggregation = selectedRegion ? aggregateRegionTotals(selectedRegion, UF_TABLE, totals) : null;
  const selectedValue = selectedMunicipality
    ? municipalityValue(municipalityTotals, selectedMunicipality.code)
    : selectedState
      ? totals.get(selectedState)
      : selectedRegion ? regionAggregation?.total : null;

  latestMapState.current = {
    selectedState,
    selectedStateInfo,
    selectedRegionForState,
    selectedMunicipality,
    totals,
    municipalityTotals,
    maxValue,
    municipalityMaxValue,
    stateScaleBreaks,
    municipalityScaleBreaks,
    unitLabel,
    loadState,
    onTerritorySelect
  };

  // React-Leaflet não substitui o callback onEachFeature de camadas já criadas.
  // Os listeners leem sempre o estado mais recente para evitar cliques com closures antigas.
  const bindArea = (feature, layer) => {
    const rawCode = territoryCode(feature);
    const code = /^\d{7}$/.test(rawCode) ? rawCode : (stateCodeFromFeature(feature) || rawCode);
    const isMunicipality = /^\d{7}$/.test(code);
    const getState = () => latestMapState.current || {};
    const getValue = state => isMunicipality
      ? municipalityValue(state.municipalityTotals, code)
      : state.totals?.get?.(code);
    const getBaseStyle = () => {
      const state = getState();
      const value = getValue(state);
      const selected = state.selectedMunicipality?.code === code;
      return {
        color: selected ? '#082e45' : '#ffffff',
        weight: selected ? 3 : (isMunicipality ? 1.15 : 1.7),
        opacity: 1,
        fillColor: colorForValue(value, state.selectedState ? state.municipalityScaleBreaks : state.stateScaleBreaks),
        fillOpacity: noValue(value) ? 0.82 : 0.94,
        dashArray: noValue(value) ? '3 2' : undefined
      };
    };
    const stateItem = isMunicipality ? stateForMunicipality(code) : UF_TABLE.find(item => item.code === code);
    const label = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = territoryName(feature);
    const subtitle = document.createElement('small');
    subtitle.textContent = `${stateItem?.nome || stateItem?.sigla || ''}${stateItem ? ` · ${regionForUf(stateItem.sigla)}` : ''}`;
    label.append(title, subtitle);
    layer.bindTooltip(label, { sticky: true, direction: 'top', opacity: 0.98, className: 'territory-map-tooltip' });
    const popup = document.createElement('div');
    const updatePopup = () => {
      const state = getState();
      const value = getValue(state);
      const stateName = isMunicipality ? (state.selectedStateInfo?.nome || stateItem?.nome || '') : (stateItem?.nome || '');
      popup.replaceChildren();
      const popupTitle = document.createElement('strong');
      popupTitle.textContent = territoryName(feature);
      const popupValue = document.createElement('div');
      popupValue.textContent = noValue(value)
        ? `Sem dado divulgado neste recorte · IBGE ${code || '—'}`
        : `${formatNumber(value)} ${state.unitLabel || 'registros'} · IBGE ${code}`;
      const popupMeta = document.createElement('small');
      popupMeta.textContent = `${stateName}${stateItem ? ` · Região ${regionForUf(stateItem.sigla || state.selectedStateInfo?.sigla || '')}` : ''}`;
      popup.append(popupTitle, popupValue, popupMeta);
    };
    updatePopup();
    layer.bindPopup(popup);
    layer.on('mouseover', () => {
      const style = getBaseStyle();
      layer.setStyle({ ...style, weight: style.weight + 1.25, color: '#073d5a', fillOpacity: 1 });
    });
    layer.on('mouseout', () => layer.setStyle(getBaseStyle()));
    layer.on('click', () => {
      const state = getState();
      if (!isMunicipality && !state.selectedState) {
        state.loadState?.(code);
      } else if (isMunicipality && state.selectedState) {
        const selected = {
          code,
          name: territoryName(feature),
          uf: state.selectedStateInfo?.sigla || stateItem?.sigla || '',
          ufName: state.selectedStateInfo?.nome || stateItem?.nome || '',
          region: state.selectedRegionForState || '',
          feature
        };
        setSelectedMunicipality(selected);
        setSearch(selected.name);
        state.onTerritorySelect?.({
          level: 'municipality', code, name: selected.name, uf: selected.uf,
          region: selected.region, hasData: getValue(state) !== null && getValue(state) !== undefined,
          records: getValue(state)
        });
      }
      updatePopup();
    });
  };

  const focusLevel = comparisonFeatures?.length ? 'municipality' : selectedMunicipality ? 'municipality' : selectedState ? 'state' : selectedRegion ? 'region' : 'country';
  const focusFeature = useMemo(() => {
    if (comparisonFeatures?.length) return asFeatureCollection(comparisonFeatures);
    if (selectedMunicipality) return selectedMunicipalityFeature;
    if (selectedState) return selectedStateFeature;
    if (selectedRegion) return asFeatureCollection(features);
    return null;
  }, [comparisonFeatures, selectedMunicipality, selectedMunicipalityFeature, selectedState, selectedStateFeature, selectedRegion, features]);
  const scopeLabel = comparisonFeatures?.length
    ? 'Municípios selecionados na comparação'
    : selectedMunicipality?.name
      ? selectedMunicipality.name + ' · ' + (selectedMunicipality.uf || selectedStateInfo?.sigla || '')
      : selectedStateInfo?.nome || selectedRegion || 'Brasil inteiro';
  const isMunicipalityMap = Boolean(selectedState || comparisonFeatures?.length);
  const activeLegendBreaks = isMunicipalityMap ? municipalityScaleBreaks : stateScaleBreaks;
  const activeLegendCount = isMunicipalityMap ? municipalityTotals.size : totals.size;
  const activeLegendRanges = activeLegendCount > 0
    ? quantileLegendRanges(activeLegendBreaks, formatNumber)
    : [];
  // React-Leaflet não atualiza a malha GeoJSON quando somente a prop "data" muda.
  // A chave abaixo recria a camada quando o IBGE devolve os polígonos municipais.
  const geoJsonLayerKey = comparisonFeatures?.length
    ? 'comparison-municipalities:' + comparisonFeatures.map(territoryCode).join(',')
    : selectedState
      ? 'municipalities:' + selectedState + ':' + (municipalities ? municipalities.features.length : 'loading')
      : 'states:' + (selectedRegion || 'all') + ':' + features.length;

  const clearMunicipality = () => {
    setSelectedMunicipality(null);
    setSearch(selectedStateInfo?.nome || '');
    onTerritorySelect?.({
      level: 'state', code: selectedState, uf: selectedStateInfo?.sigla || '',
      name: selectedStateInfo?.nome || '', region: selectedRegionForState,
      hasData: totals.has(selectedState), records: totals.get(selectedState)
    });
  };


  return <section className="epidemiological-map-explorer" aria-label="Mapa epidemiológico 2D do Brasil">
    <div className="epidemiological-map-search">
      <form onSubmit={event => { event.preventDefault(); runSearch(); }}>
        <label htmlFor="epidemiological-map-search"><Search size={17} /><span className="visually-hidden">Buscar região, estado, sigla, município ou código IBGE</span></label>
        <input
          id="epidemiological-map-search"
          value={search}
          onFocus={() => { if (isGeoSearchTerm(search)) setSearchOpen(true); }}
          onChange={event => { setSearch(event.target.value); setSearchResults([]); setSearchNotice(''); setSearchOpen(true); setActiveSearchIndex(-1); }}
          onKeyDown={event => {
            if (event.key === 'Escape') { setSearchOpen(false); setSearchResults([]); }
            if (event.key === 'ArrowDown' && searchResults.length) { event.preventDefault(); setActiveSearchIndex(index => Math.min(index + 1, searchResults.length - 1)); }
            if (event.key === 'ArrowUp' && searchResults.length) { event.preventDefault(); setActiveSearchIndex(index => index <= 0 ? searchResults.length - 1 : index - 1); }
          }}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={searchOpen && isGeoSearchTerm(search)}
          aria-controls="territory-search-results"
          aria-activedescendant={searchResults[activeSearchIndex] ? `territory-option-${searchResults[activeSearchIndex].type}-${searchResults[activeSearchIndex].code}` : undefined}
          placeholder="Digite 3+ letras, uma UF, região ou código IBGE…"
          autoComplete="off"
        />
        {searchLoading && <span className="territory-search-spinner" aria-label="Buscando localidades"><LoaderCircle size={16} className="geospatial-spinner" /></span>}
        {search && <button type="button" aria-label="Limpar busca" className="territory-search-clear" onClick={() => { searchSequence.current += 1; searchController.current?.abort(); searchController.current = null; if (searchTimer.current) window.clearTimeout(searchTimer.current); searchTimer.current = null; setSearch(''); setSearchResults([]); setSearchOpen(false); setSearchNotice(''); setSearchLoading(false); }}><X size={16} /></button>}
        <button type="submit" disabled={searchLoading || !isGeoSearchTerm(search)}>{searchLoading ? 'Buscando' : 'Buscar'}</button>
      </form>
      {searchOpen && isGeoSearchTerm(search) && <div className="territory-search-popover">
        <div className="territory-search-popover-heading">
          <span>{searchLoading ? 'Consultando localidades…' : 'Sugestões de localidades'}</span>
          {!searchLoading && searchResults.length > 0 && <small>{searchResults.length} resultado(s)</small>}
        </div>
        {searchResults.length > 0 && <ul id="territory-search-results" className="territory-search-results" role="listbox" aria-label="Localidades encontradas no IBGE">
          {searchResults.map((result, index) => <li key={`${result.type}:${result.code}`}>
            <button
              id={`territory-option-${result.type}-${result.code}`}
              type="button"
              role="option"
              aria-selected={activeSearchIndex === index}
              className={activeSearchIndex === index ? 'is-active' : ''}
              onClick={() => chooseSearchResult(result)}
            >
              <span className="territory-result-icon"><MapPinned size={16} /></span>
              <span className="territory-result-copy">
                <b>{result.name}</b>
                <small>{result.type === 'region'
                  ? 'Região geográfica do Brasil'
                  : result.type === 'state'
                    ? `Estado · ${result.uf} · Região ${result.region} · IBGE ${result.code}`
                    : `Município · ${result.ufName} (${result.uf}) · Região ${result.region} · IBGE ${result.code}`}</small>
              </span>
              <span className={`territory-result-type ${result.type}`}>{result.type === 'region' ? 'Região' : result.type === 'state' ? 'UF' : 'Município'}</span>
            </button>
          </li>)}
        </ul>}
        {!searchLoading && searchNotice && <p className="territory-search-empty">{searchNotice}</p>}
        {!searchLoading && !searchNotice && !searchResults.length && <p className="territory-search-empty">Digite mais um pouco para ver as localidades disponíveis.</p>}
        {searchResults.length > 0 && <div className="territory-search-keyboard-hint"><ArrowUp size={12} /><ArrowDown size={12} /> use as setas e pressione Enter para selecionar</div>}
      </div>}
    </div>

    <div className="epidemiological-map-territory-controls">
      <label>Região
        <select value={selectedRegion} onChange={event => chooseRegion(event.target.value)}>
          <option value="">Todas as regiões</option>
          {REGIONS.map(region => <option key={region} value={region}>{region}</option>)}
        </select>
      </label>
      <label>Unidade da Federação
        <select value={selectedState} onChange={event => event.target.value ? loadState(event.target.value) : clearSelection()}>
          <option value="">Brasil inteiro</option>
          {UF_TABLE.filter(item => !selectedRegion || regionForUf(item.sigla) === selectedRegion).map(item => <option key={item.code} value={item.code}>{item.nome} · {item.sigla}</option>)}
        </select>
      </label>
      {selectedState && <label>Município
        <select value={selectedMunicipality?.code || ''} disabled={loadingMunicipalities || !municipalities?.features?.length} onChange={event => {
          if (!event.target.value) {
            clearMunicipality();
            return;
          }
          const feature = municipalities?.features?.find(item => territoryCode(item) === event.target.value);
          if (!feature) return;
          const selected = {
            code: event.target.value, name: territoryName(feature), uf: selectedStateInfo?.sigla || '',
            ufName: selectedStateInfo?.nome || '', region: selectedRegionForState, feature
          };
          setSelectedMunicipality(selected);
          setSearch(selected.name);
          onTerritorySelect?.({
            level: 'municipality', code: selected.code, name: selected.name, uf: selected.uf,
            region: selected.region, hasData: municipalityValue(municipalityTotals, selected.code) !== null,
            records: municipalityValue(municipalityTotals, selected.code)
          });
        }}>
          <option value="">Todos os municípios de {selectedStateInfo?.sigla || 'UF'}</option>
          {(municipalities?.features || []).map(feature => <option key={territoryCode(feature)} value={territoryCode(feature)}>{territoryName(feature)}</option>)}
        </select>
      </label>}
      {(selectedState || selectedRegion) && <button type="button" className="btn-outline-custom" onClick={clearSelection}><Compass size={14} /> Brasil inteiro</button>}
    </div>

    {error && <div className="epidemiological-map-error" role="status"><AlertCircle size={15} />{error}</div>}
    {loadingMunicipalities && <div className="epidemiological-map-loading" role="status"><LoaderCircle size={15} className="geospatial-spinner" /> Carregando limites oficiais do IBGE…</div>}

    <div className="epidemiology-map-heading">
      <div><span>VISUALIZAÇÃO TERRITORIAL</span><strong>{scopeLabel}</strong></div>
      <span className="epidemiology-map-source"><i /> Malha oficial IBGE</span>
    </div>
    <div className="map-frame epidemiology-map-frame">
      <MapContainer
        center={[-14.2, -51.9]}
        zoom={4}
        minZoom={3}
        maxZoom={13}
        maxBounds={[[-36.5, -76], [7, -31]]}
        maxBoundsViscosity={0.88}
        scrollWheelZoom
        preferCanvas
        zoomControl={false}
        attributionControl={false}
      >
        {features.length > 0 && <GeoJSON
          key={geoJsonLayerKey}
          data={asFeatureCollection(features)}
          style={feature => {
            const rawCode = territoryCode(feature);
            const code = /^\d{7}$/.test(rawCode) ? rawCode : (stateCodeFromFeature(feature) || rawCode);
            const isMunicipality = /^\d{7}$/.test(code);
            const value = isMunicipality ? municipalityValue(municipalityTotals, code) : totals.get(code);
            const isSelected = selectedMunicipality?.code === code;
            return {
              color: isSelected ? '#082e45' : '#ffffff',
              weight: isSelected ? 3 : (isMunicipality ? 1.15 : 1.7),
              opacity: 1,
              fillColor: colorForValue(value, (selectedState || comparisonFeatures?.length) ? municipalityScaleBreaks : stateScaleBreaks),
              fillOpacity: noValue(value) ? 0.82 : 0.94,
              dashArray: noValue(value) ? '3 2' : undefined
            };
          }}
          onEachFeature={bindArea}
        />}
        <FitGeoFeature feature={focusFeature} fallbackFeatures={features} level={focusLevel} />
        <MapResizeHandler />
        <MapFocusControls selectedFeature={focusFeature} countryFeatures={geojson?.features || []} level={focusLevel} />
      </MapContainer>
      {!features.length && <div className="epidemiology-map-empty-state"><MapPinned size={26} /><strong>Área geográfica indisponível</strong><span>Não foi possível carregar os limites deste território agora.</span></div>}
    </div>

    <div className="epidemiological-map-legend" aria-label="Legenda do indicador">
      <div className="epidemiological-map-legend-title">
        <strong>{isMunicipalityMap ? 'Casos prováveis por município · ' + (selectedStateInfo?.sigla || 'UF') : 'Casos prováveis por Unidade da Federação'}</strong>
        <small>Escala por quantis calculada separadamente para {isMunicipalityMap ? 'os municípios desta UF' : 'as UFs do Brasil'}.</small>
      </div>
      <span><i className="is-no-data" /> Sem dado divulgado</span>
      {activeLegendRanges.length > 0
        ? activeLegendRanges.map(range => <span key={range.className}><i className={range.className} /> {range.label}</span>)
        : <span><i className="is-no-data" /> {dataLoading || loadingMunicipalities ? 'Carregando valores territoriais…' : 'Sem valores publicados para esta escala'}</span>}
      <small>
        Valores em {unitLabel}. {isMunicipalityMap
          ? municipalityTotals.size + ' municípios com valor publicado nesta UF. '
          : totals.size + ' de 27 UFs com valor publicado. '}
        {isMunicipalityMap && !loadingMunicipalities ? 'Clique no contorno de um município para selecioná-lo. ' : ''}
        Territórios sem dado permanecem neutros e não representam zero.
      </small>
    </div>

    {(selectedMunicipality || selectedState || selectedRegion) && <aside className="epidemiological-territory-detail" aria-live="polite">
      <button type="button" aria-label="Limpar seleção territorial" onClick={() => selectedMunicipality ? clearMunicipality() : clearSelection()}><X size={14} /></button>
      <small>{selectedMunicipality
        ? `MUNICÍPIO · ${selectedMunicipality.uf || selectedStateInfo?.sigla || ''} · REGIÃO ${selectedMunicipality.region || selectedRegionForState} · IBGE ${selectedMunicipality.code}`
        : selectedState ? `UNIDADE DA FEDERAÇÃO · ${selectedStateInfo?.sigla || ''} · REGIÃO ${selectedRegionForState} · IBGE ${selectedState}` : `REGIÃO · ${selectedRegion}`}</small>
      <strong>{selectedMunicipality?.name || selectedStateInfo?.nome || selectedRegion}</strong>
      <span>{noValue(selectedValue) ? 'Indicador indisponível neste recorte; a ausência de dado não equivale a zero.' : `${formatNumber(selectedValue)} ${unitLabel}`}</span>
      {selectedRegion && regionAggregation?.hasData && <small className="epidemiological-region-coverage">{regionAggregation.availableStates} de {regionAggregation.expectedStates} UFs com dados publicados{regionAggregation.complete ? ' · cobertura completa' : ' · total parcial das UFs disponíveis'}</small>}
    </aside>}
    <p className="map-attribution-note">Malhas territoriais oficiais do IBGE · visualização vetorial 2D sem tiles externos. Dados epidemiológicos agregados; nenhum ponto individual de paciente é exibido.</p>
  </section>;
}
