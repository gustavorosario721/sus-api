import { useMemo, useState } from 'react';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis
} from 'recharts';
import { formatNumber } from '../../lib/data.js';

const PALETTE = ['#177b94', '#3fb6c8', '#1f9a8f', '#8d86d6', '#7fd8b9', '#0d4b6e'];
const basisNames = {
  uf_informada: 'UF informada pela fonte',
  uf_notificacao: 'UF do município de notificação',
  estabelecimento: 'UF do estabelecimento',
  paciente: 'UF de residência do paciente',
  municipio_informado: 'UF derivada do município de notificação',
  endereco_estabelecimento: 'UF do endereço do estabelecimento',
  mista: 'bases territoriais mistas'
};

function EmptyChart({ reason }) {
  return <div className="empty-state chart-empty"><b>Visualização indisponível</b><span>{reason}</span></div>;
}

function ChartNote({ measureLabel, sourceLabel, referencePeriod, geography }) {
  return <p className="infographic-chart-meta">
    Medida: {measureLabel}. Unidade conforme a fonte.{geography ? ` Território: ${geography}.` : ''}
    {' '}Fonte: {sourceLabel || 'não informada'}. Período: {referencePeriod || 'não identificado nos registros retornados'}.
  </p>;
}

function difference(left, right) {
  const a = Number(left);
  const b = Number(right);
  return Number.isFinite(a) && Number.isFinite(b) ? a - b : null;
}

export default function InfographicCharts({
  byYear = [], byState = [], byMunicipality = [], byCategory = [], dimensions = {},
  compositionNotApplicable = false, measureLabel = 'Medida retornada', sourceLabel, referencePeriod
}) {
  const [territoryLevel, setTerritoryLevel] = useState('state');
  const [comparisonBasis, setComparisonBasis] = useState('');
  const [selectedTerritories, setSelectedTerritories] = useState([]);
  const [selectedPeriods, setSelectedPeriods] = useState([]);
  const timeReason = dimensions?.time?.reason || 'A fonte não trouxe um campo temporal reconhecido.';
  const territoryReason = dimensions?.territory?.reason || 'A fonte não trouxe um campo territorial reconhecido.';
  const categoryReason = dimensions?.composition?.reason
    || (compositionNotApplicable ? 'Esta composição não se aplica à base selecionada.' : 'A fonte não trouxe categorias reconhecidas.');
  const territoryOptions = [
    ...(byState.length ? [{ id: 'state', label: 'UF', items: byState }] : []),
    ...(byMunicipality.length ? [{ id: 'municipality', label: 'Município', items: byMunicipality }] : [])
  ];
  const activeTerritory = territoryOptions.find(option => option.id === territoryLevel) || territoryOptions[0];
  const territorySeries = activeTerritory?.items || [];
  const territoryLabel = activeTerritory?.label || 'Território';
  const basisKey = item => item.basis || dimensions?.territory?.basis || 'nao_informada';
  const basisOptions = useMemo(() => [...new Set(territorySeries.map(basisKey))], [territorySeries, dimensions?.territory?.basis]);
  const activeBasis = basisOptions.includes(comparisonBasis) ? comparisonBasis : basisOptions[0] || '';
  const comparableTerritories = territorySeries.filter(item => basisKey(item) === activeBasis);
  const comparisonsHaveKnownBasis = activeBasis !== 'mista' || comparableTerritories.every(item => item.basis);
  const territoryComparisonAvailable = comparableTerritories.length > 1 && comparisonsHaveKnownBasis;
  const firstTerritory = comparableTerritories.find(item => item._key === selectedTerritories[0]) || comparableTerritories[0];
  const secondTerritory = comparableTerritories.find(item => item._key === selectedTerritories[1] && item._key !== firstTerritory?._key)
    || comparableTerritories.find(item => item._key !== firstTerritory?._key);
  const effectiveTerritories = [firstTerritory, secondTerritory].filter(Boolean);
  const selectedTerritoryKeys = new Set(effectiveTerritories.map(item => item._key));
  const firstPeriod = byYear.find(item => String(item.name) === String(selectedPeriods[0])) || byYear[0];
  const secondPeriod = byYear.find(item => String(item.name) === String(selectedPeriods[1]) && String(item.name) !== String(firstPeriod?.name))
    || [...byYear].reverse().find(item => String(item.name) !== String(firstPeriod?.name));
  const effectivePeriods = [firstPeriod, secondPeriod].filter(Boolean);
  const selectedPeriodNames = new Set(effectivePeriods.map(item => String(item.name)));
  const territoryTitle = territoryLabel === 'Município' ? 'Distribuição por município' : 'Distribuição por UF';
  const geographyNote = territoryLabel === 'Município'
    ? 'Municípios conforme código ou nome retornado pela fonte'
    : basisNames[dimensions?.territory?.basis] || 'UF identificada na resposta';
  const onTerritoryLevelChange = event => {
    setTerritoryLevel(event.target.value);
    setComparisonBasis('');
    setSelectedTerritories([]);
  };
  const onTerritorySelect = (index, key) => {
    setSelectedTerritories(previous => {
      const next = [previous[0] || '', previous[1] || ''];
      next[index] = key || '';
      if (key && next[1 - index] === key) next[1 - index] = '';
      return next;
    });
  };
  const onPeriodSelect = (index, name) => {
    setSelectedPeriods(previous => {
      const next = [previous[0] || '', previous[1] || ''];
      next[index] = String(name ?? '');
      if (next[1 - index] === next[index]) next[1 - index] = '';
      return next;
    });
  };
  const onChartTerritoryClick = entry => {
    const item = entry?.payload?._key ? entry.payload
      : entry?._key ? entry
        : entry?.activePayload?.find(payload => payload?.payload?._key)?.payload;
    if (!item?._key) return;
    const nextBasis = basisKey(item);
    if (nextBasis !== activeBasis) {
      setComparisonBasis(nextBasis);
      setSelectedTerritories([]);
    }
    const currentSlot = selectedTerritories[0] === item._key ? 0 : selectedTerritories[1] === item._key ? 1 : -1;
    if (currentSlot >= 0) onTerritorySelect(currentSlot, '');
    else onTerritorySelect(!selectedTerritories[0] ? 0 : !selectedTerritories[1] ? 1 : 1, item._key);
  };
  const onChartPeriodClick = entry => {
    const name = entry?.activeLabel;
    if (name !== undefined && name !== null) onPeriodSelect(1, name);
  };
  const territorialDelta = effectiveTerritories.length === 2
    ? difference(effectiveTerritories[0].value, effectiveTerritories[1].value)
    : null;
  const periodDelta = effectivePeriods.length === 2
    ? difference(effectivePeriods[1].value, effectivePeriods[0].value)
    : null;

  return <section className="infographic-chart-grid" aria-label="Gráficos do recorte consultado">
    <p className="infographic-chart-scope">Os gráficos usam apenas os valores agregados disponíveis na resposta desta consulta. A ausência de um campo ou grupo não é preenchida como zero.</p>
    <article className="infographic-chart-card">
      <div className="chart-title"><div><span className="eyebrow">SÉRIE DO RECORTE</span><h3>Distribuição por período</h3></div></div>
      <ChartNote measureLabel={measureLabel} sourceLabel={sourceLabel} referencePeriod={referencePeriod} />
      {byYear.length ? <ResponsiveContainer width="100%" height={270}>
        <AreaChart data={byYear} accessibilityLayer onClick={onChartPeriodClick}>
          <defs><linearGradient id="infographicTimeFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#177b94" stopOpacity={0.34} /><stop offset="95%" stopColor="#177b94" stopOpacity={0.02} /></linearGradient></defs>
          <CartesianGrid strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="name" />
          <YAxis tickFormatter={formatNumber} />
          <Tooltip formatter={value => [formatNumber(value), measureLabel]} />
          <Area type="monotone" dataKey="value" name={measureLabel} stroke="#177b94" strokeWidth={2.5} fill="url(#infographicTimeFill)" dot={{ r: 5, strokeWidth: 1.5, fill: "#177b94" }} activeDot={{ r: 7, cursor: 'pointer' }} />
        </AreaChart>
      </ResponsiveContainer> : <EmptyChart reason={timeReason} />}
    </article>

    <article className="infographic-chart-card">
      <div className="chart-title infographic-chart-heading">
        <div><span className="eyebrow">COMPARAÇÃO TERRITORIAL</span><h3>{territoryTitle}</h3></div>
        {territoryOptions.length > 1 && <label className="infographic-chart-select"><span>Agrupar por:</span>
          <select value={activeTerritory?.id || 'state'} onChange={onTerritoryLevelChange} aria-label="Agrupar comparação territorial por">
            {territoryOptions.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
          </select>
        </label>}
      </div>
      <ChartNote measureLabel={measureLabel} sourceLabel={sourceLabel} referencePeriod={referencePeriod} geography={geographyNote} />
      {territorySeries.length ? <ResponsiveContainer width="100%" height={320}>
        <BarChart data={territorySeries} layout="vertical" margin={{ left: 8, right: 14 }} accessibilityLayer>
          <CartesianGrid strokeDasharray="3 3" horizontal={false} />
          <XAxis type="number" tickFormatter={formatNumber} />
          <YAxis type="category" dataKey="name" width={132} tick={{ fontSize: 10 }} />
          <Tooltip formatter={value => [formatNumber(value), measureLabel]} />
          <Bar dataKey="value" name={measureLabel} fill="#1a7894" radius={[0, 4, 4, 0]} cursor="pointer" onClick={onChartTerritoryClick}>
            {territorySeries.map((item, index) => <Cell key={`${item._key || item.name}-${index}`} fill={selectedTerritoryKeys.has(item._key) ? '#e58b28' : '#1a7894'} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer> : <EmptyChart reason={territoryReason} />}
    </article>

    <article className="infographic-chart-card infographic-chart-card-composition">
      <div className="chart-title"><div><span className="eyebrow">COMPOSIÇÃO</span><h3>{compositionNotApplicable ? 'Composição não fornecida pela fonte' : 'Distribuição por categoria'}</h3></div></div>
      <ChartNote measureLabel={measureLabel} sourceLabel={sourceLabel} referencePeriod={referencePeriod} />
      {byCategory.length && !compositionNotApplicable ? <ResponsiveContainer width="100%" height={300}>
        <PieChart accessibilityLayer>
          <Pie data={byCategory} dataKey="value" nameKey="name" innerRadius={62} outerRadius={104} paddingAngle={2}>
            {byCategory.map((item, index) => <Cell key={`${item.name}-${index}`} fill={PALETTE[index % PALETTE.length]} />)}
          </Pie>
          <Tooltip formatter={value => [formatNumber(value), measureLabel]} />
          <Legend />
        </PieChart>
      </ResponsiveContainer> : <EmptyChart reason={categoryReason} />}
      <p className="infographic-chart-footnote">Os valores descrevem a resposta recebida e não representam automaticamente totais nacionais.</p>
    </article>

    <section className="infographic-comparisons" aria-label="Comparação de territórios e períodos">
      <div className="infographic-comparison-heading"><div><span className="eyebrow">EXPLORAR DIFERENÇAS</span><h3>Comparar valores do recorte</h3></div><p>Compare apenas grupos e períodos presentes nesta resposta. Os valores não são ajustados por população nem representam incidência ou cobertura.</p></div>
      <div className="infographic-comparison-grid">
        <article className="infographic-comparison-card">
          <div className="infographic-comparison-title"><b>Territórios</b><span>{territoryLabel} · {measureLabel}</span></div>
          {territoryOptions.length > 1 && <label className="infographic-comparison-field">Nível territorial<select value={activeTerritory?.id || 'state'} onChange={onTerritoryLevelChange}>
            {territoryOptions.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
          </select></label>}
          {basisOptions.length > 1 && <label className="infographic-comparison-field">Base territorial<select value={activeBasis} onChange={event => { setComparisonBasis(event.target.value); setSelectedTerritories([]); }}>
            {basisOptions.map(basis => <option key={basis} value={basis}>{basisNames[basis] || basis}</option>)}
          </select></label>}
          {!territoryComparisonAvailable ? <p className="infographic-comparison-empty">{comparisonsHaveKnownBasis ? 'A resposta não contém dois territórios comparáveis.' : 'A fonte mistura bases territoriais sem identificar cada grupo; a comparação foi desativada.'}</p> : <>
            <div className="infographic-comparison-selects">
              {[0, 1].map(index => <label className="infographic-comparison-field" key={index}>{index === 0 ? 'Território A' : 'Território B'}
                <select value={effectiveTerritories[index]?._key || ''} onChange={event => onTerritorySelect(index, event.target.value)} aria-label={`Território ${index === 0 ? 'A' : 'B'} para comparação`}>
                  {comparableTerritories.map(item => <option key={item._key} value={item._key} disabled={index === 1 && item._key === effectiveTerritories[0]?._key}>{item.name}</option>)}
                </select>
              </label>)}
            </div>
            {effectiveTerritories.length === 2 && <div className="infographic-comparison-values"><div><small>{effectiveTerritories[0].name}</small><b>{formatNumber(effectiveTerritories[0].value)}</b></div><div><small>{effectiveTerritories[1].name}</small><b>{formatNumber(effectiveTerritories[1].value)}</b></div><div className="infographic-comparison-delta"><small>Diferença (A − B)</small><b>{territorialDelta === null ? '—' : formatNumber(territorialDelta)}</b></div></div>}
            <small className="infographic-comparison-hint">Clique em uma barra ou escolha os territórios. A diferença usa a medida informada pela fonte.</small>
          </>}
        </article>

        <article className="infographic-comparison-card">
          <div className="infographic-comparison-title"><b>Períodos</b><span>{measureLabel}</span></div>
          {byYear.length < 2 ? <p className="infographic-comparison-empty">A resposta não contém dois períodos para comparação.</p> : <>
            <div className="infographic-comparison-selects">
              {[0, 1].map(index => <label className="infographic-comparison-field" key={index}>{index === 0 ? 'Período A' : 'Período B'}
                <select value={effectivePeriods[index]?.name || ''} onChange={event => onPeriodSelect(index, event.target.value)} aria-label={`Período ${index === 0 ? 'A' : 'B'} para comparação`}>
                  {byYear.map(item => <option key={item.name} value={item.name} disabled={index === 1 && String(item.name) === String(effectivePeriods[0]?.name)}>{item.name}</option>)}
                </select>
              </label>)}
            </div>
            {effectivePeriods.length === 2 && <div className="infographic-comparison-values"><div><small>{effectivePeriods[0].name}</small><b>{formatNumber(effectivePeriods[0].value)}</b></div><div><small>{effectivePeriods[1].name}</small><b>{formatNumber(effectivePeriods[1].value)}</b></div><div className="infographic-comparison-delta"><small>Diferença (B − A)</small><b>{periodDelta === null ? '—' : formatNumber(periodDelta)}</b></div></div>}
            <small className="infographic-comparison-hint">Clique em um ponto da série ou escolha os períodos. O intervalo segue a referência publicada pela fonte.</small>
          </>}
        </article>
      </div>
    </section>
  </section>;
}
