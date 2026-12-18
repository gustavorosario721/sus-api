import { useEffect, useMemo, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { getGeoStates } from '../../api.js';
import { aggregateTerritorialTotals } from '../../geo3d/territorialData.js';
import EpidemiologicalMap2D from './EpidemiologicalMap2D.jsx';

export default function EpidemiologicalMap({ rows = [], indicatorLabel = 'Registros agregados', unitLabel = 'registros', context = {}, onTerritorySelect }) {
  const [geojson, setGeojson] = useState(null);
  const [geoError, setGeoError] = useState('');
  const aggregation = useMemo(() => aggregateTerritorialTotals(rows), [rows]);
  const maxStateValue = useMemo(() => Math.max(1, ...aggregation.byUf.values()), [aggregation]);
  const maxMunicipalityValue = useMemo(() => Math.max(1, ...aggregation.byMunicipality.values()), [aggregation]);

  useEffect(() => {
    let active = true;
    getGeoStates().then(value => {
      if (!active) return;
      if (value?.type !== 'FeatureCollection' || !Array.isArray(value.features) || value.features.length < 20) {
        throw new Error('O serviço do IBGE retornou uma malha estadual incompleta.');
      }
      setGeojson(value);
    }).catch(error => { if (active) setGeoError(error.message || 'Não foi possível carregar as malhas oficiais do IBGE.'); });
    return () => { active = false; };
  }, []);

  return <div className="epidemiology-map-2d-panel">
    <div className="epidemiology-map-scope"><b>{indicatorLabel}</b><span>{context.sourceLabel || 'Fonte da consulta'} · referência {context.competence || 'não informada'} · valores apenas da resposta carregada.</span><span>Ausência de valor não equivale a zero; nenhum ponto individual é exibido.</span></div>
    {geoError && <div className="methodology-warning" role="alert"><AlertCircle size={15} /> {geoError}</div>}
    {geojson && <EpidemiologicalMap2D geojson={geojson} totals={aggregation.byUf} municipalityTotals={aggregation.byMunicipality} maxValue={maxStateValue} municipalityMaxValue={maxMunicipalityValue} unitLabel={unitLabel} onTerritorySelect={onTerritorySelect} />}
    {!geojson && !geoError && <div className="epidemiological-map-loading" role="status">Carregando limites oficiais do IBGE…</div>}
    {geojson && geojson.completeness === 'partial' && <p className="methodology-warning">Malha parcial do IBGE. UFs sem geometria: {(geojson.missingStates || []).join(', ') || 'não identificadas'}.</p>}
    <p className="map-attribution-note">Malhas vetoriais oficiais do IBGE · mapa restrito ao território brasileiro. Valores agregados sem localização de pacientes.</p>
  </div>;
}
