import { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, AlertCircle, MapPinned } from 'lucide-react';
import { GeoJSON, MapContainer, TileLayer } from 'react-leaflet';
import { getGeoStates } from '../../api.js';
import { Loading } from '../../components/ui.jsx';
import { aggregateTerritorialTotals } from '../../geo3d/territorialData.js';
import { stateCodeFromFeature } from '../../geo3d/territories.js';
import { formatNumber } from '../../lib/data.js';
import BrazilGeospatialMap from './BrazilGeospatialMap.jsx';

function legacyStateStyle(feature, totals, maxValue) {
  const value = totals.get(stateCodeFromFeature(feature));
  if (value === undefined) return { color: '#e3edf1', weight: 1, fillColor: '#dce7eb', fillOpacity: 0.84 };
  const fraction = Math.min(1, value / maxValue);
  return {
    color: '#ffffff', weight: 1.1,
    fillColor: fraction > 0.72 ? '#126c80' : fraction > 0.42 ? '#39a0ae' : fraction > 0.16 ? '#83cbd0' : '#c0e4e5',
    fillOpacity: 0.9
  };
}

export function LegacyEpidemiologicalMap({ geojson, totals, maxValue, indicatorLabel, unitLabel }) {
  const bindArea = (feature, layer) => {
    const properties = feature?.properties || {};
    const code = stateCodeFromFeature(feature);
    const name = properties.nome || properties.name || properties.NM_UF || `UF ${code || ''}`;
    const value = totals.get(code);
    const content = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = name;
    const amount = document.createElement('div');
    amount.textContent = value === undefined
      ? 'Sem registros na página consultada'
      : `${formatNumber(value)} ${unitLabel || indicatorLabel}`;
    content.append(title, amount);
    layer.bindPopup(content);
  };
  return <div className="map-frame epidemiology-map-frame">
    <MapContainer center={[-14.2, -51.9]} zoom={4} minZoom={3} maxZoom={10} scrollWheelZoom preferCanvas>
      <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
      <GeoJSON data={geojson} style={feature => legacyStateStyle(feature, totals, maxValue)} onEachFeature={bindArea} />
    </MapContainer>
  </div>;
}

export default function EpidemiologicalMap({ rows, indicatorLabel = 'Registros agregados', unitLabel = 'registros na página', context = {}, onTerritorySelect }) {
  const [geojson, setGeojson] = useState(null);
  const [view, setView] = useState('3d');
  const [mapFailed, setMapFailed] = useState(false);
  const [geoError, setGeoError] = useState('');
  const [geoLoading, setGeoLoading] = useState(false);
  const aggregation = useMemo(() => aggregateTerritorialTotals(rows), [rows]);
  const totals = aggregation.byUf;
  const maxValue = useMemo(() => Math.max(1, ...totals.values()), [totals]);

  const loadStates = useCallback(async () => {
    setGeoLoading(true);
    setGeoError('');
    try {
      const data = await getGeoStates();
      if (data?.type !== 'FeatureCollection' || !Array.isArray(data.features) || data.features.length < 20) {
        throw new Error('O serviço do IBGE retornou uma malha estadual incompleta.');
      }
      setGeojson(data);
      setGeoError(data.completeness === 'partial'
        ? `Malha parcial do IBGE. UFs sem geometria: ${(data.missingStates || []).join(', ') || 'não identificadas'}.`
        : '');
    } catch (error) {
      setGeoError(error.message || 'Não foi possível carregar as malhas do IBGE.');
    } finally {
      setGeoLoading(false);
    }
  }, []);

  useEffect(() => { loadStates(); }, [loadStates]);

  const failTo2d = useCallback(() => {
    setMapFailed(true);
    setView('2d');
  }, []);

  return <section className="epidemiology-map-card">
    <div className="map-result-heading">
      <span><MapPinned size={16} /> Exploração epidemiológica · Brasil, UFs e municípios</span>
      <div className="map-view-switch" role="group" aria-label="Modo de visualização do mapa">
        <button type="button" className={view === '3d' ? 'active' : ''} aria-pressed={view === '3d'} disabled={mapFailed} onClick={() => setView('3d')}>3D</button>
        <button type="button" className={view === '2d' ? 'active' : ''} aria-pressed={view === '2d'} onClick={() => setView('2d')}>2D</button>
      </div>
    </div>
    <div className="epidemiology-map-scope" role="note">
      <b>Concentração de registros</b>
      <span>{context.sourceLabel || indicatorLabel} · referência {context.competence || 'não informada'} · valores limitados à página retornada.</span>
      <span>Sem denominador populacional ou método de classificação: taxa e risco não são calculados. Os polígonos não representam endereços de pacientes.</span>
    </div>
    {geoError && <div className="methodology-warning" role="alert"><AlertCircle size={16} /> {geoError} <button type="button" className="btn-outline-custom" onClick={loadStates} disabled={geoLoading}>{geoLoading ? 'Tentando…' : 'Tentar novamente'}</button></div>}
    {!geojson && geoLoading && <Loading label="Carregando limites territoriais oficiais do IBGE…" />}
    {geojson && !mapFailed && <BrazilGeospatialMap
      statesGeojson={geojson}
      epidemiologyData={aggregation}
      context={context}
      indicatorLabel={indicatorLabel}
      unitLabel={unitLabel}
      mode={view}
      onRenderFailure={failTo2d}
      onTerritorySelect={onTerritorySelect}
    />}
    {geojson && mapFailed && <>
      <div className="methodology-warning" role="status"><AlertCircle size={16} /> A renderização WebGL não está disponível. Exibindo a alternativa 2D com a mesma contagem por UF.</div>
      <LegacyEpidemiologicalMap geojson={geojson} totals={totals} maxValue={maxValue} indicatorLabel={indicatorLabel} unitLabel={unitLabel} />
    </>}
    {!rows.length && <div className="empty-state"><Activity size={20} /><b>Consulte uma base epidemiológica para gerar a camada</b></div>}
    <div className="map-attribution-note">Malhas oficiais do IBGE · Cartografia de referência: OpenFreeMap / OpenMapTiles / OpenStreetMap. As contagens acompanham somente o resultado retornado pela consulta.</div>
  </section>;
}
