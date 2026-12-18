import { useCallback, useEffect, useRef, useState, useMemo } from 'react';
import { LocateFixed, MapPinned, Search, X } from 'lucide-react';
import { MapContainer, TileLayer, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet.markercluster';
import 'leaflet.heat';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';
import { supabase } from '../../supabase.js';
import { useAuth } from '../../hooks/useAuth.js';
import { facilityPoint, formatNumber } from '../../lib/data.js';
function MapViewport({ points }) {
  const map = useMap();
  useEffect(() => {
    const id = window.setTimeout(() => {
      map.invalidateSize();
      if (points.length > 0) {
        const bounds = L.latLngBounds(points.map(point => [point.lat, point.lng]));
        if (bounds.isValid()) map.fitBounds(bounds, { padding: [28, 28], maxZoom: 9 });
      }
    }, 120);
    return () => window.clearTimeout(id);
  }, [map, points]);
  return null;
}
function MapControls() {
  const map = useMap();
  const [message, setMessage] = useState('');
  const locate = () => {
    if (!navigator.geolocation) { setMessage('Geolocalização não disponível neste navegador.'); return; }
    setMessage('Solicitando autorização de localização…');
    navigator.geolocation.getCurrentPosition(
      position => {
        map.flyTo([position.coords.latitude, position.coords.longitude], 13, { duration: 0.8 });
        setMessage('Localização exibida conforme a autorização do navegador.');
      },
      error => setMessage(error.code === 1 ? 'Permissão de localização negada.' : 'Não foi possível obter sua localização.'),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
    );
  };
  return <div className="map-floating-controls">
    <button type="button" onClick={locate} title="Usar minha localização" aria-label="Usar minha localização"><LocateFixed size={15} /> Localizar</button>
    <button type="button" onClick={() => { map.flyTo([-14.2, -51.9], 4, { duration: 0.7 }); setMessage('Visualização nacional do Brasil.'); }} title="Voltar à visão do Brasil"><MapPinned size={14} /> Brasil</button>
    {message && <span role="status">{message}</span>}
  </div>;
}

function ClusteredFacilityMarkers({ points, selectedId, onSelectPoint }) {
  const map = useMap();
  const clusterRef = useRef(null);
  const markerById = useRef(new Map());
  useEffect(() => {
    if (typeof L.markerClusterGroup !== 'function') return undefined;
    markerById.current.clear();
    const cluster = L.markerClusterGroup({
      chunkedLoading: true,
      spiderfyOnMaxZoom: true,
      showCoverageOnHover: false,
      maxClusterRadius: 55,
      iconCreateFunction(group) {
        return L.divIcon({ className: 'health-cluster-icon', html: `<span>${group.getChildCount()}</span>`, iconSize: [42, 42] });
      }
    });
    for (const point of points) {
      const marker = L.marker([point.lat, point.lng], {
        title: point.name,
        icon: L.divIcon({ className: 'health-facility-marker', html: '<span></span>', iconSize: [18, 18], iconAnchor: [9, 9] })
      });
      const popup = document.createElement('div');
      const title = document.createElement('strong'); title.textContent = point.name;
      const type = document.createElement('div'); type.textContent = point.category;
      const locality = document.createElement('small'); locality.textContent = `${point.city}${point.uf ? ` · ${point.uf}` : ''}`;
      const code = document.createElement('small'); code.textContent = `CNES: ${point.id}`;
      popup.append(title, type, locality, code);
      marker.bindPopup(popup);
      marker.on('click', () => onSelectPoint?.(point.id));
      cluster.addLayer(marker);
      markerById.current.set(String(point.id), marker);
    }
    clusterRef.current = cluster;
    map.addLayer(cluster);
    return () => { map.removeLayer(cluster); cluster.clearLayers(); markerById.current.clear(); clusterRef.current = null; };
  }, [map, points, onSelectPoint]);
  useEffect(() => {
    if (!selectedId || !clusterRef.current) return;
    const marker = markerById.current.get(String(selectedId));
    if (marker) clusterRef.current.zoomToShowLayer(marker, () => marker.openPopup());
  }, [selectedId, points]);
  return null;
}

function FacilityHeatLayer({ points, enabled }) {
  const map = useMap();
  useEffect(() => {
    if (!enabled || typeof L.heatLayer !== 'function' || !points.length) return undefined;
    const layer = L.heatLayer(points.map(point => [point.lat, point.lng, 0.7]), { radius: 24, blur: 18, maxZoom: 12, minOpacity: 0.22 });
    layer.addTo(map);
    return () => map.removeLayer(layer);
  }, [map, points, enabled]);
  return null;
}

function MapStateCapture({ onChange }) {
  const map = useMap();
  useEffect(() => {
    const capture = () => {
      const center = map.getCenter();
      onChange({ center_lat: center.lat, center_lng: center.lng, zoom: map.getZoom() });
    };
    capture();
    map.on('moveend', capture);
    return () => map.off('moveend', capture);
  }, [map, onChange]);
  return null;
}

function RestoreSavedMapView({ userId, viewId, onRestore }) {
  const map = useMap();
  useEffect(() => {
    let active = true;
    if (!userId || !supabase) return () => { active = false; };
    let query = supabase.from('saved_map_views').select('center_lat,center_lng,zoom,layers').eq('user_id', userId);
    query = viewId ? query.eq('id', viewId) : query.order('created_at', { ascending: false }).limit(1);
    query.maybeSingle().then(({ data }) => {
      if (!active || !data || !Number.isFinite(Number(data.center_lat)) || !Number.isFinite(Number(data.center_lng))) return;
      map.setView([Number(data.center_lat), Number(data.center_lng)], Number(data.zoom) || 4, { animate: false });
      onRestore?.(data.layers || []);
    });
    return () => { active = false; };
  }, [map, userId, viewId, onRestore]);
  return null;
}

export default function FacilityMap({ rows, full = false, filters = {}, mapViewId, selectedId, onSelectPoint }) {
  const { user } = useAuth();
  const [showHeat, setShowHeat] = useState(false);
  const [mapView, setMapView] = useState({ center_lat: -14.2, center_lng: -51.9, zoom: 4 });
  const [mapSaveMessage, setMapSaveMessage] = useState('');
  const [facilitySearch, setFacilitySearch] = useState('');
  const [savedMapView, setSavedMapView] = useState(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const frameRef = useRef(null);
  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement && document.fullscreenElement === frameRef.current));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  const allPoints = useMemo(() => rows.map(facilityPoint).filter(Boolean), [rows]);
  const matchingPoints = useMemo(() => {
    const term = facilitySearch.trim().toLocaleLowerCase('pt-BR');
    if (!term) return allPoints;
    return allPoints.filter(point => [point.name, point.category, point.city, point.uf, point.id]
      .some(value => String(value || '').toLocaleLowerCase('pt-BR').includes(term)));
  }, [allPoints, facilitySearch]);
  const points = useMemo(() => matchingPoints.slice(0, 1500), [matchingPoints]);
  const captureMapView = useCallback(view => setMapView(view), []);
  const restoreLayers = useCallback(layers => setShowHeat(Boolean(layers?.find(layer => layer.key === 'facility-density')?.enabled)), []);
  useEffect(() => {
    let active = true;
    if (!user?.id || !supabase) return () => { active = false; };
    let query = supabase.from('saved_map_views').select('center_lat,center_lng,zoom,layers').eq('user_id', user.id);
    query = mapViewId ? query.eq('id', mapViewId) : query.order('created_at', { ascending: false }).limit(1);
    query.maybeSingle().then(({ data }) => {
      if (!active || !data || !Number.isFinite(Number(data.center_lat)) || !Number.isFinite(Number(data.center_lng))) return;
      const view = { center_lat: Number(data.center_lat), center_lng: Number(data.center_lng), zoom: Number(data.zoom) || 4, bearing: 0 };
      setMapView(view);
      setSavedMapView(view);
    });
    return () => { active = false; };
  }, [user?.id, mapViewId]);
  const saveMapView = async () => {
    if (!user) { window.dispatchEvent(new Event('acolhesus:open-auth')); return; }
    if (!supabase) { setMapSaveMessage('Configure as variáveis públicas do Supabase para sincronizar as visualizações.'); return; }
    const name = window.prompt('Nome desta visualização do mapa:', 'Minha visualização');
    if (!name?.trim()) return;
    const { error } = await supabase.from('saved_map_views').insert({
      user_id: user.id, name: name.trim().slice(0, 120),
      center_lat: mapView.center_lat, center_lng: mapView.center_lng,
      zoom: Math.max(2, Math.min(18, Math.round(mapView.zoom))),
      layers: [
        { key: 'facility-density', enabled: Boolean(showHeat) },
        { key: 'healthFacilities', enabled: true },
        { key: 'stateBoundaries', enabled: true },
        { key: 'municipalBoundaries', enabled: true },
        { key: 'cities', enabled: true }
      ], filters
    });
    setMapSaveMessage(error ? 'Não foi possível salvar a visualização na sua conta.' : 'Visualização salva na sua conta Supabase.');
  };
  const fallbackMap = <MapContainer center={[-14.2, -51.9]} zoom={4} minZoom={3} maxZoom={18} scrollWheelZoom preferCanvas>
    <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
    <MapViewport points={points} />
    <MapControls />
    <MapStateCapture onChange={captureMapView} />
    <RestoreSavedMapView userId={user?.id} viewId={mapViewId} onRestore={restoreLayers} />
    <ClusteredFacilityMarkers points={points} selectedId={selectedId} onSelectPoint={onSelectPoint} />
    <FacilityHeatLayer points={points} enabled={showHeat} />
  </MapContainer>;
  const missingCoordinates = Math.max(0, rows.length - allPoints.length);
  return <>
    <div className="map-command-strip">
      <label className="map-command-search"><Search size={17} /><input value={facilitySearch} onChange={event => setFacilitySearch(event.target.value)} placeholder="Buscar unidade, município, tipo ou CNES…" aria-label="Buscar estabelecimento no mapa" />{facilitySearch && <button type="button" onClick={() => setFacilitySearch('')} aria-label="Limpar busca"><X size={15} /></button>}</label>
      <div className="map-command-stats" aria-live="polite">
        <span><b>{formatNumber(matchingPoints.length)}</b><small>com coordenadas</small></span>
        <span><b>{formatNumber(rows.length)}</b><small>na consulta</small></span>
        <span><b>{formatNumber(missingCoordinates)}</b><small>sem coordenadas</small></span>
      </div>
    </div>
    <div ref={frameRef} className={`map-frame map-frame-immersive ${full ? 'map-frame-full' : ''}`}>
      {fallbackMap}
      <div className="map-toolbar glass-panel">
        <span className="map-mode-label">Mapa 2D</span>
        <label><input type="checkbox" checked={showHeat} onChange={event => setShowHeat(event.target.checked)} /> Concentração de unidades</label>
        <div><button type="button" onClick={saveMapView}>Salvar vista</button><button type="button" aria-pressed={isFullscreen} onClick={() => (document.fullscreenElement ? document.exitFullscreen?.() : frameRef.current?.requestFullscreen?.())}>{isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}</button></div>
      </div>
      {mapSaveMessage && <div className="map-save-message" role="status">{mapSaveMessage}</div>}
      <div className="map-floating-legend glass-panel"><span><i className="legend-point" /> Estabelecimento</span><span><i className="legend-cluster" /> Agrupamento</span></div>
    </div>
    <div className="map-attribution-note map-immersive-note">{matchingPoints.length > points.length ? `Exibindo ${formatNumber(points.length)} de ${formatNumber(matchingPoints.length)} estabelecimentos encontrados nesta página da consulta. ` : ''}{facilitySearch && matchingPoints.length === 0 ? 'Nenhum estabelecimento desta página corresponde à busca.' : ''} Marcadores usam apenas coordenadas publicadas na base consultada. A camada de concentração representa a distribuição dos estabelecimentos, não incidência de doenças.</div>
  </>;
}
