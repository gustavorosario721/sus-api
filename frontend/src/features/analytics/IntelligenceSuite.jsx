import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity, AlertTriangle, BarChart3, CalendarDays, CheckCircle2, Database,
  MapPinned, ShieldCheck
} from 'lucide-react';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Line,
  LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis
} from 'recharts';
import EpidemiologicalMap from '../maps/EpidemiologicalMap.jsx';
import { UF_TABLE } from '../../geo3d/territories.js';
import { formatNumber } from '../../lib/data.js';
import './intelligence-suite.css';

const REGIONS = {
  AC: 'Norte', AP: 'Norte', AM: 'Norte', PA: 'Norte', RO: 'Norte', RR: 'Norte', TO: 'Norte',
  AL: 'Nordeste', BA: 'Nordeste', CE: 'Nordeste', MA: 'Nordeste', PB: 'Nordeste', PE: 'Nordeste', PI: 'Nordeste', RN: 'Nordeste', SE: 'Nordeste',
  DF: 'Centro-Oeste', GO: 'Centro-Oeste', MT: 'Centro-Oeste', MS: 'Centro-Oeste',
  ES: 'Sudeste', MG: 'Sudeste', RJ: 'Sudeste', SP: 'Sudeste',
  PR: 'Sul', RS: 'Sul', SC: 'Sul'
};
const MONTHS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const TABS = [
  { id: 'atlas', label: 'Atlas epidemiológico', icon: MapPinned, note: 'Mapa territorial' },
  { id: 'calendar', label: 'Calendário epidemiológico', icon: CalendarDays, note: 'Sazonalidade' },
  { id: 'benchmark', label: 'Benchmark territorial', icon: BarChart3, note: 'Comparação' },
  { id: 'quality', label: 'Observatório da qualidade', icon: ShieldCheck, note: 'Confiabilidade' },
  { id: 'radar', label: 'Radar de tendências', icon: Activity, note: 'Variações' }
];

function valueOfRow(row) {
  for (const key of ['registros_na_pagina', 'doses_aplicadas', 'qt_leitos', 'qt_leitos_gerais', 'quantidade_total_de_leitos_do_hosptial', 'qt_equipamento']) {
    const value = Number(row?.[key]);
    if (row?.[key] !== null && row?.[key] !== undefined && row?.[key] !== '' && Number.isFinite(value) && value >= 0) return value;
  }
  return 1;
}

function yearOfRow(row) {
  const raw = row?.nu_ano ?? row?.ano ?? row?.ano_is ?? row?.ano_aplicacao;
  if (raw !== null && raw !== undefined && /^\d{4}$/.test(String(raw).trim())) return String(raw).trim();
  const period = String(row?.nu_comp ?? row?.competencia ?? row?.comp ?? row?.dt_vacina ?? row?.data_vacina ?? '');
  const match = period.match(/^(\d{4})[-/]?(\d{2})/);
  return match ? match[1] : null;
}

function monthOfRow(row) {
  const raw = row?.nu_mes ?? row?.mes ?? row?.mes_aplicacao;
  if (raw !== null && raw !== undefined && /^\d{1,2}$/.test(String(raw).trim())) {
    const month = Number(raw);
    return month >= 1 && month <= 12 ? String(month).padStart(2, '0') : null;
  }
  const period = String(row?.nu_comp ?? row?.competencia ?? row?.comp ?? row?.dt_vacina ?? row?.data_vacina ?? '');
  const match = period.match(/^(\d{4})[-/]?(\d{2})/);
  if (match && Number(match[2]) >= 1 && Number(match[2]) <= 12) return match[2];
  return null;
}

function municipalityCodeOf(row) {
  const raw = row?.id_municip ?? row?.id_municipio ?? row?.co_ibge ?? row?.codigo_municipio ?? row?.co_municipio_estabelecimento ?? row?.codigo_municipio_estabelecimento;
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.length === 6) return digits;
  if (digits.length === 7) return digits;
  return null;
}

function ufOfRow(row) {
  const raw = String(row?.sg_uf_not ?? row?.sg_uf_notificacao ?? row?.sg_uf ?? row?.uf ?? row?.codigo_uf ?? row?.sg_uf_estabelecimento ?? '').trim().toUpperCase();
  const bySigla = UF_TABLE.find(item => item.sigla === raw);
  if (bySigla) return bySigla.sigla;
  const byCode = UF_TABLE.find(item => item.code === raw.padStart(2, '0'));
  if (byCode) return byCode.sigla;
  const code = municipalityCodeOf(row);
  return code ? (UF_TABLE.find(item => item.code === code.slice(0, 2))?.sigla || null) : null;
}

function buildTerritorySets(rows, analytics) {
  const stateValues = new Map();
  (analytics?.byState || []).forEach(item => {
    const sigla = String(item.name || '').toUpperCase().slice(0, 2);
    if (REGIONS[sigla]) stateValues.set(sigla, (stateValues.get(sigla) || 0) + (Number(item.value) || 0));
  });
  const municipalValues = new Map();
  for (const row of rows || []) {
    const code = municipalityCodeOf(row);
    if (!code) continue;
    const value = valueOfRow(row);
    const current = municipalValues.get(code) || {
      key: code, code, name: String(row.municipio ?? row.mun_lpi ?? row.nome_municipio ?? `Município ${code}`),
      uf: ufOfRow(row) || code.slice(0, 2), value: 0, basis: row.base_territorial || null
    };
    current.value += value;
    municipalValues.set(code, current);
  }
  const states = [...stateValues.entries()].map(([sigla, value]) => {
    const metadata = UF_TABLE.find(item => item.sigla === sigla);
    return { key: sigla, code: sigla, name: metadata?.nome || sigla, sigla, region: REGIONS[sigla], value };
  }).sort((a, b) => b.value - a.value);
  const municipalities = [...municipalValues.values()].map(item => ({ ...item, name: `${item.name} · ${item.uf}` })).sort((a, b) => b.value - a.value);
  const regionValues = new Map();
  for (const item of states) regionValues.set(item.region, (regionValues.get(item.region) || 0) + item.value);
  const regions = [...regionValues.entries()].map(([name, value]) => ({ key: name, code: name, name, value })).sort((a, b) => b.value - a.value);
  return { states, municipalities, regions };
}

function buildSelectedYearSeries(rows, level, selectedItems) {
  const selected = new Map(selectedItems.map(item => [item.key, item]));
  const yearMap = new Map();
  for (const row of rows || []) {
    const year = yearOfRow(row);
    if (!year) continue;
    const uf = ufOfRow(row);
    const code = municipalityCodeOf(row);
    let key = null;
    if (level === 'uf') key = uf;
    if (level === 'region') key = REGIONS[uf];
    if (level === 'municipio') key = code;
    if (!key || !selected.has(key)) continue;
    const yearBucket = yearMap.get(year) || { year };
    yearBucket[key] = (yearBucket[key] || 0) + valueOfRow(row);
    yearMap.set(year, yearBucket);
  }
  return [...yearMap.values()].sort((a, b) => Number(a.year) - Number(b.year));
}

function percent(value, total) {
  return total > 0 ? `${(value / total * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%` : '—';
}

function EmptyPanel({ title, description }) {
  return <div className="intel-empty"><Database size={20} /><b>{title}</b><span>{description}</span></div>;
}

function AtlasPanel({ rows, context, onTerritorySelect, selectedTerritory }) {
  return <div className="intel-atlas-layout">
    <div className="intel-atlas-map"><EpidemiologicalMap rows={rows} indicatorLabel={context.measureLabel || 'Registros'} unitLabel={context.measureLabel || 'registros'} context={context} onTerritorySelect={onTerritorySelect} /></div>
    <aside className="intel-atlas-aside">
      <div className="intel-panel-kicker">NAVEGAÇÃO TERRITORIAL</div>
      <h3>Explore o território e acompanhe o recorte</h3>
      <p>Selecione uma UF para carregar seus limites municipais oficiais do IBGE. Ao escolher um município, a plataforma destaca o código territorial e o valor disponível na consulta.</p>
      {selectedTerritory ? <div className="intel-selection-card">
        <span>{selectedTerritory.level === 'municipality' ? 'MUNICÍPIO SELECIONADO' : 'UNIDADE DA FEDERAÇÃO SELECIONADA'}</span>
        <b>{selectedTerritory.name}</b>
        <small>{selectedTerritory.level === 'municipality' ? `Código IBGE ${selectedTerritory.code}` : `UF ${selectedTerritory.uf || selectedTerritory.code}`}</small>
        <strong>{selectedTerritory.hasData ? formatNumber(selectedTerritory.records || 0) : 'Sem valor nesta resposta'}</strong>
        <button type="button" className="intel-action" disabled={!selectedTerritory.hasData} onClick={() => onTerritorySelect({ ...selectedTerritory, promote: true })}>Usar no Benchmark <span>→</span></button>
        {!selectedTerritory.hasData && <small>Este território não possui registros mapeáveis na resposta atual; não será adicionado como se tivesse valor zero.</small>}
      </div> : <div className="intel-atlas-hint"><MapPinned size={18} /><span>O painel de seleção aparecerá aqui após clicar em uma UF ou município no mapa.</span></div>}
      <div className="intel-method-note"><b>Leitura territorial</b><span>Concentração de registros na resposta consultada. Os polígonos não representam localização de pacientes, incidência, risco ou taxa populacional.</span></div>
      <div className="intel-context-line"><span>Fonte</span><b>{context.sourceLabel || 'Não identificada'}</b><span>Referência</span><b>{context.referencePeriod || 'Não informada'}</b></div>
    </aside>
  </div>;
}

function CalendarPanel({ analytics, result, rows }) {
  const [selectedCell, setSelectedCell] = useState(null);
  const weekly = Array.isArray(analytics?.byEpiWeek) ? analytics.byEpiWeek : [];
  const monthly = Array.isArray(analytics?.byYearMonth) && analytics.byYearMonth.length
    ? analytics.byYearMonth
    : (() => {
        const map = new Map();
        for (const row of rows || []) {
          const year = yearOfRow(row);
          const month = monthOfRow(row);
          if (!year || !month) continue;
          const key = `${year}-${month}`;
          map.set(key, (map.get(key) || 0) + valueOfRow(row));
        }
        return [...map.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => a.name.localeCompare(b.name));
      })();
  const hasWeeks = weekly.length > 0;
  const sourceRows = hasWeeks ? weekly : monthly;
  const years = [...new Set(sourceRows.map(item => hasWeeks ? String(item.year) : String(item.name).slice(0, 4)))].sort((a, b) => Number(a) - Number(b));
  const columns = hasWeeks ? Array.from({ length: 53 }, (_, index) => index + 1) : Array.from({ length: 12 }, (_, index) => index + 1);
  const max = Math.max(1, ...sourceRows.map(item => Number(item.value) || 0));
  const cells = new Map(sourceRows.map(item => {
    const year = hasWeeks ? String(item.year) : String(item.name).slice(0, 4);
    const period = hasWeeks ? Number(item.week) : Number(String(item.name).slice(5, 7));
    return [`${year}:${period}`, Number(item.value) || 0];
  }));
  const selectedKey = selectedCell ? `${selectedCell.year}:${selectedCell.period}` : null;
  const selectedValue = selectedKey ? cells.get(selectedKey) : undefined;
  const selectedYearTotal = selectedCell ? sourceRows.filter(item => (hasWeeks ? String(item.year) : String(item.name).slice(0, 4)) === selectedCell.year).reduce((sum, item) => sum + (Number(item.value) || 0), 0) : 0;
  const selectedLabel = selectedCell ? (hasWeeks ? `Semana epidemiológica ${selectedCell.period}` : MONTHS[selectedCell.period - 1]) : '';
  const sourceLabel = result?.source?.label || result?.source?.id || 'Fonte da consulta';
  return <div className="intel-calendar-layout">
    <div className="intel-module-intro"><div><span className="intel-panel-kicker">DISTRIBUIÇÃO TEMPORAL</span><h3>{hasWeeks ? 'Intensidade por semana epidemiológica' : 'Distribuição mensal disponível'}</h3><p>{hasWeeks ? 'Cada célula representa um ano e uma semana válida informada pela base.' : 'A fonte atual não forneceu semana epidemiológica válida. A visualização mensal só aparece quando há mês de referência nos dados publicados.'}</p></div><span className="intel-unit-tag">{hasWeeks ? 'Semana epidemiológica' : 'Mês de referência'}</span></div>
    {!sourceRows.length ? <EmptyPanel title="Calendário semanal indisponível neste recorte" description={analytics?.dimensions?.epidemiologicalWeek?.reason || 'A base consultada não expôs semana ou mês de referência válidos. Nenhum período foi estimado.'} /> : <>
      <div className="intel-heatmap-wrap" role="region" aria-label={hasWeeks ? 'Matriz de calor por ano e semana epidemiológica' : 'Matriz de calor por ano e mês'} tabIndex={0}>
        <div className="intel-heatmap" style={{ '--intel-calendar-columns': columns.length }}>
          <div className="intel-heatmap-corner">Ano</div>
          {columns.map(period => <div className="intel-heatmap-head" key={period}>{hasWeeks ? `S${String(period).padStart(2, '0')}` : MONTHS[period - 1]}</div>)}
          {years.map(year => <div className="intel-heatmap-year-row" key={year}>
            <b>{year}</b>
            {columns.map(period => {
              const value = cells.get(`${year}:${period}`);
              const ratio = value === undefined ? 0 : Math.min(1, value / max);
              const intensity = value === undefined ? 0 : Math.max(0.11, 0.18 + ratio * 0.78);
              return <button key={`${year}-${period}`} type="button" className={`intel-heat-cell ${value === undefined ? 'is-empty' : ''} ${selectedKey === `${year}:${period}` ? 'is-active' : ''}`} style={value === undefined ? undefined : { '--heat-intensity': intensity }} title={value === undefined ? `${year} · ${hasWeeks ? `Semana ${period}` : MONTHS[period - 1]}: sem valor divulgado` : `${year} · ${hasWeeks ? `Semana epidemiológica ${period}` : MONTHS[period - 1]}: ${formatNumber(value)} registros`} aria-label={value === undefined ? `${year}, ${hasWeeks ? `semana ${period}` : MONTHS[period - 1]}, sem valor divulgado` : `${year}, ${hasWeeks ? `semana ${period}` : MONTHS[period - 1]}, ${formatNumber(value)} registros`} aria-pressed={selectedKey === `${year}:${period}`} onClick={() => setSelectedCell({ year, period })} />;
            })}
          </div>)}
        </div>
      </div>
      <div className="intel-heatmap-legend"><span>Menor intensidade</span><i /><i /><i /><i /><span>Maior intensidade</span><small>Célula vazia = sem valor divulgado; não equivale a zero.</small></div>
      {selectedCell && <article className="intel-calendar-detail" aria-live="polite"><div><span className="intel-panel-kicker">DETALHE DA CÉLULA</span><h4>{selectedLabel} · {selectedCell.year}</h4></div>{selectedValue === undefined ? <p>Não há valor divulgado para esta célula. Pode representar ausência na resposta ou supressão pelo limiar de privacidade; não é interpretado como zero.</p> : <><strong>{formatNumber(selectedValue)} registros</strong><p>{selectedYearTotal > 0 ? `${percent(selectedValue, selectedYearTotal)} do total divulgado para ${selectedCell.year} nesta matriz.` : 'Participação não calculável.'}</p></>}<small>Fonte: {sourceLabel} · {result?.source?.competence || 'Período de referência não informado'}</small></article>}
      <div className="intel-calendar-chart">
        <div className="intel-chart-heading"><div><span className="intel-panel-kicker">CURVA TEMPORAL</span><h4>{hasWeeks ? 'Registros por semana epidemiológica' : 'Registros por mês'}</h4></div></div>
        <ResponsiveContainer width="100%" height={260}>
          <LineChart data={sourceRows.map(item => ({ ...item, label: item.name }))} margin={{ top: 10, right: 20, left: 2, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="label" tick={{ fontSize: 11 }} interval="preserveStartEnd" />
            <YAxis tickFormatter={formatNumber} width={78} />
            <Tooltip formatter={value => [formatNumber(value), 'Registros']} />
            <Line type="monotone" dataKey="value" name="Registros" stroke="#187f96" strokeWidth={2.4} dot={false} activeDot={{ r: 5 }} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <p className="intel-data-note">{hasWeeks ? 'A agregação semanal respeita o limiar de privacidade da base. Semanas ausentes ou suprimidas não são convertidas em zero.' : 'Esta base não está sendo apresentada como calendário epidemiológico semanal. O eixo mensal utiliza somente os campos mensais reconhecidos na fonte.'}</p>
    </>}
    {result?.scope?.complete === false && <div className="intel-warning"><AlertTriangle size={16} /> Série parcial: a leitura sazonal pode mudar quando as páginas restantes estiverem disponíveis.</div>}
  </div>;
}

function BenchmarkPanel({ rows, analytics, selectedMapTerritory, onTerritorySelect }) {
  const sets = useMemo(() => buildTerritorySets(rows, analytics), [rows, analytics]);
  const [level, setLevel] = useState('uf');
  const [viewMode, setViewMode] = useState('absolute');
  const [selectedKeys, setSelectedKeys] = useState([]);
  const options = level === 'uf' ? sets.states : level === 'region' ? sets.regions : sets.municipalities;
  const optionKey = options.map(item => item.key).join('|');
  useEffect(() => {
    setSelectedKeys(options.slice(0, Math.min(3, options.length)).map(item => item.key));
  }, [level, optionKey]);
  useEffect(() => {
    if (!selectedMapTerritory?.promote) return;
    const nextLevel = selectedMapTerritory.level === 'municipality' ? 'municipio'
      : selectedMapTerritory.level === 'state' ? 'uf' : null;
    const key = selectedMapTerritory.level === 'municipality' ? String(selectedMapTerritory.code || '')
      : selectedMapTerritory.level === 'state' ? String(selectedMapTerritory.uf || '') : '';
    if (!nextLevel || !key) return;
    if (level !== nextLevel) {
      setLevel(nextLevel);
      return;
    }
    if (!options.some(item => item.key === key)) return;
    setSelectedKeys(current => [...new Set([...current, key])].slice(-6));
  }, [selectedMapTerritory, level, optionKey]);
  const selected = options.filter(item => selectedKeys.includes(item.key));
  const totalSelected = selected.reduce((sum, item) => sum + item.value, 0);
  const chartData = selected.map(item => ({
    ...item,
    chartValue: viewMode === 'share' ? (totalSelected ? item.value / totalSelected * 100 : 0) : item.value,
    share: totalSelected ? item.value / totalSelected * 100 : 0
  }));
  const allRanked = [...options].sort((a, b) => b.value - a.value);
  const trendData = buildSelectedYearSeries(rows, level, selected);
  const colors = ['#187f96', '#7a65b5', '#d28a39', '#269b80', '#bb6175', '#5f83bc'];
  const toggle = key => setSelectedKeys(current => {
    if (current.includes(key)) return current.filter(item => item !== key);
    if (current.length >= 6) return current;
    return [...current, key];
  });
  return <div className="intel-benchmark-layout">
    <div className="intel-module-intro"><div><span className="intel-panel-kicker">COMPARAÇÃO MULTITERRITORIAL</span><h3>Compare de 2 a 6 territórios</h3><p>Os valores usam a mesma fonte, o mesmo filtro e a mesma medida do recorte consultado.</p></div><span className="intel-unit-tag">{analytics?.measureLabel || 'Registros'}</span></div>
    <div className="intel-benchmark-controls">
      <label>Nível territorial<select value={level} onChange={event => setLevel(event.target.value)}><option value="region">Região</option><option value="uf">Estado / UF</option><option value="municipio">Município</option></select></label>
      <label>Visualização<select value={viewMode} onChange={event => setViewMode(event.target.value)}><option value="absolute">Valores absolutos</option><option value="share">Participação no grupo (%)</option></select></label>
      <div className="intel-selected-count">{selected.length}/6 selecionados <small>mínimo 2 para comparar</small></div>
    </div>
    {options.length ? <>
      <div className="intel-territory-picker" role="group" aria-label="Selecionar territórios para comparação">
        {options.map(item => <label key={item.key} className={selectedKeys.includes(item.key) ? 'is-selected' : ''}>
          <input type="checkbox" checked={selectedKeys.includes(item.key)} disabled={!selectedKeys.includes(item.key) && selectedKeys.length >= 6} onChange={() => toggle(item.key)} />
          <span>{item.name}</span><small>{formatNumber(item.value)}</small>
        </label>)}
      </div>
      {selected.length < 2 ? <EmptyPanel title="Selecione pelo menos dois territórios" description="Os territórios disponíveis dependem dos códigos e grupos presentes na resposta consultada." /> : <>
        <div className="intel-benchmark-grid">
          <article className="intel-benchmark-card intel-benchmark-main-chart">
            <div className="intel-chart-heading"><div><span className="intel-panel-kicker">RANKING DO GRUPO</span><h4>{viewMode === 'share' ? 'Participação proporcional' : 'Comparação de valores absolutos'}</h4></div></div>
            <ResponsiveContainer width="100%" height={Math.max(260, selected.length * 58)}>
              <BarChart data={chartData} layout="vertical" margin={{ top: 8, right: 24, left: 14, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                <XAxis type="number" tickFormatter={viewMode === 'share' ? value => `${Number(value).toFixed(0)}%` : formatNumber} />
                <YAxis type="category" dataKey="name" width={132} tick={{ fontSize: 11 }} />
                <Tooltip formatter={value => [viewMode === 'share' ? `${Number(value).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%` : formatNumber(value), viewMode === 'share' ? 'Participação' : analytics?.measureLabel || 'Valor']} />
                <Bar dataKey="chartValue" radius={[0, 7, 7, 0]}>{chartData.map((item, index) => <Cell key={item.key} fill={colors[index % colors.length]} />)}</Bar>
              </BarChart>
            </ResponsiveContainer>
          </article>
          <article className="intel-benchmark-card">
            <div className="intel-chart-heading"><div><span className="intel-panel-kicker">LEITURA AUTOMÁTICA</span><h4>O que diferencia o grupo</h4></div></div>
            <div className="intel-benchmark-insights">
              <div><small>Maior valor</small><b>{[...selected].sort((a, b) => b.value - a.value)[0]?.name || '—'}</b><strong>{formatNumber(Math.max(...selected.map(item => item.value)))}</strong></div>
              <div><small>Menor valor</small><b>{[...selected].sort((a, b) => a.value - b.value)[0]?.name || '—'}</b><strong>{formatNumber(Math.min(...selected.map(item => item.value)))}</strong></div>
              <div><small>Diferença absoluta</small><b>Maior − menor</b><strong>{formatNumber(Math.max(...selected.map(item => item.value)) - Math.min(...selected.map(item => item.value)))}</strong></div>
            </div>
            <p className="intel-data-note">A participação é calculada somente sobre os territórios selecionados. Diferenças não indicam causalidade nem desempenho ajustado por população.</p>
          </article>
        </div>
        {trendData.length > 1 && <article className="intel-benchmark-card intel-benchmark-trend">
          <div className="intel-chart-heading"><div><span className="intel-panel-kicker">SÉRIE COMPARATIVA</span><h4>Evolução temporal dos territórios selecionados</h4></div></div>
          <ResponsiveContainer width="100%" height={280}>
            <LineChart data={trendData} margin={{ top: 10, right: 18, left: 4, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="year" /><YAxis tickFormatter={formatNumber} /><Tooltip formatter={value => formatNumber(value)} /><Legend />
              {selected.map((item, index) => <Line key={item.key} type="monotone" dataKey={item.key} name={item.name} stroke={colors[index % colors.length]} strokeWidth={2.2} dot={{ r: 3 }} connectNulls={false} />)}
            </LineChart>
          </ResponsiveContainer>
        </article>}
      </>}
      <article className="intel-benchmark-card">
        <div className="intel-chart-heading"><div><span className="intel-panel-kicker">TABELA ANALÍTICA</span><h4>Posição no universo disponível</h4></div><small>Ranking da resposta atual</small></div>
        <div className="intel-data-table-wrap"><table className="intel-data-table"><thead><tr><th>Posição</th><th>Território</th><th>Valor</th><th>Participação selecionada</th></tr></thead><tbody>
          {allRanked.map((item, index) => <tr key={item.key} className={selectedKeys.includes(item.key) ? 'is-selected' : ''}><td>#{index + 1}</td><td>{item.name}</td><td>{formatNumber(item.value)}</td><td>{selectedKeys.includes(item.key) ? percent(item.value, totalSelected) : '—'}</td></tr>)}
        </tbody></table></div>
      </article>
      <p className="intel-data-note">A opção “por 100 mil habitantes” não é exibida porque este recorte não contém um denominador populacional do IBGE alinhado ao período e à unidade territorial. Comparações de município dependem de códigos IBGE presentes nos registros publicados.</p>
    </> : <EmptyPanel title="Sem territórios comparáveis" description={level === 'municipio' ? 'A resposta não contém códigos municipais reconhecidos e válidos para comparação.' : 'A resposta atual não trouxe grupos territoriais suficientes para esta comparação.'} />}
  </div>;
}

function QualityPanel({ result, analytics, rows }) {
  const quality = result?.privacy?.quality || null;
  const sourceRows = Number(quality?.sourceRows ?? result?.scope?.rowsRead ?? rows.length) || 0;
  const metrics = quality ? [
    { label: 'Ano de referência identificado', count: quality.rowsWithYear, basis: sourceRows },
    { label: 'UF de notificação identificada', count: quality.rowsWithNotificationUf, basis: sourceRows },
    { label: 'Código municipal válido', count: quality.rowsWithValidMunicipality, basis: sourceRows },
    ...(quality.weekFieldAvailable ? [{ label: 'Semana epidemiológica válida', count: quality.rowsWithWeek, basis: sourceRows }] : [])
  ] : [];
  const ratio = item => item.basis > 0 && item.count !== null && item.count !== undefined ? Math.min(100, item.count / item.basis * 100) : null;
  const statusLabel = {
    online: 'Fonte respondeu', partial: 'Consulta parcial', cached: 'Resultado em cache', cached_stale: 'Cache desatualizado',
    timeout: 'Tempo esgotado', unavailable: 'Indisponível', restricted: 'Acesso restrito', limited: 'Limite da fonte', unverified: 'Não verificada'
  };
  const sourceStatus = result?.sourceStatus || (result?.scope?.complete === false ? 'partial' : 'online');
  return <div className="intel-quality-layout">
    <div className="intel-module-intro"><div><span className="intel-panel-kicker">RASTREABILIDADE E COBERTURA</span><h3>O que sabemos sobre esta resposta</h3><p>Os critérios abaixo descrevem a consulta e os campos públicos efetivamente disponíveis. Não é uma nota arbitrária de confiabilidade.</p></div><span className={`intel-status-tag ${['online', 'cached'].includes(sourceStatus) ? 'is-ok' : 'is-warning'}`}><i />{statusLabel[sourceStatus] || sourceStatus}</span></div>
    <div className="intel-quality-facts">
      <div><small>Registros de origem analisados</small><b>{formatNumber(result?.scope?.rowsRead ?? quality?.sourceRows ?? rows.length)}</b><span>Após leitura das páginas disponíveis</span></div>
      <div><small>Páginas lidas</small><b>{result?.scope ? `${formatNumber(result.scope.pagesRead)} / ${formatNumber(result.scope.requestedPages)}` : 'Não informado'}</b><span>{result?.scope?.complete === true ? 'Leitura completa do escopo' : result?.scope?.complete === false ? 'Leitura interrompida ou limitada' : 'Cobertura não informada'}</span></div>
      <div><small>Consulta realizada</small><b>{result?.fetchedAt ? new Date(result.fetchedAt).toLocaleString('pt-BR') : 'Não informada'}</b><span>Data de acesso da aplicação</span></div>
      <div><small>Referência da fonte</small><b>{result?.source?.competence || 'Não informada'}</b><span>Competência / período indicado pela fonte</span></div>
    </div>
    {metrics.length ? <article className="intel-quality-card">
      <div className="intel-chart-heading"><div><span className="intel-panel-kicker">COMPLETUDE DOS CAMPOS</span><h4>Presença dos campos no conjunto recebido</h4></div></div>
      {metrics.map(item => <div className="intel-quality-meter" key={item.label}><div><b>{item.label}</b><strong>{ratio(item) === null ? 'Suprimido' : `${ratio(item).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`}</strong></div><div className="intel-quality-track"><i style={{ width: `${ratio(item) || 0}%` }} /></div><small>{item.count === null || item.count === undefined ? `Contagem inferior ao limiar de ${result?.privacy?.minimumGroupSize || 5}; percentual não divulgado.` : `${formatNumber(item.count)} de ${formatNumber(item.basis)} registros de origem`}</small></div>)}
      {quality.rowsWithInvalidMunicipalityCode > 0 && <p className="intel-warning"><AlertTriangle size={15} /> {formatNumber(quality.rowsWithInvalidMunicipalityCode)} registros tinham código municipal informado, mas fora dos formatos reconhecidos.</p>}
      {quality.hasSuppressedCounts && <p className="intel-data-note">Algumas contagens de completude ficaram abaixo do limiar de privacidade e foram suprimidas; percentuais correspondentes não são estimados.</p>}
      <small className="intel-data-note">Métricas calculadas antes da agregação pública. Contagens abaixo do limiar são ocultadas; valores individuais não são expostos.</small>
    </article> : <EmptyPanel title="Completude campo a campo não disponível" description="A fonte ou o perfil de privacidade não forneceu diagnóstico de qualidade em nível bruto. A interface não infere campos ausentes a partir de dados já agregados." />}
    <div className="intel-quality-checks">
      <div><CheckCircle2 size={17} /><span><b>Fonte e período identificados</b><small>{result?.source?.label || 'Fonte não identificada'} · {result?.source?.competence || 'período não informado'}</small></span></div>
      <div>{result?.scope?.complete === false ? <AlertTriangle size={17} /> : <CheckCircle2 size={17} />}<span><b>Cobertura da leitura</b><small>{result?.scope?.note || 'A fonte não informou a cobertura integral da consulta.'}</small></span></div>
      <div><ShieldCheck size={17} /><span><b>Proteção de pequenos grupos</b><small>{result?.privacy?.minimumGroupSize ? `Grupos menores que ${result.privacy.minimumGroupSize} registros são suprimidos.` : result?.privacy?.note || 'Regra específica não informada nesta resposta.'}</small></span></div>
      <div><Database size={17} /><span><b>Dados de origem e cache</b><small>{result?.cache?.stale ? 'Foi usado cache desatualizado; não representa uma atualização atual.' : result?.cache?.hit ? 'Resposta obtida do cache da aplicação.' : 'Consulta executada contra a integração configurada.'}</small></span></div>
    </div>
    {analytics?.dimensions && <div className="intel-dimension-grid">{Object.entries(analytics.dimensions).map(([key, item]) => <div key={key}><small>{({ territory: 'Território', time: 'Ano / período', epidemiologicalWeek: 'Semana epidemiológica', composition: 'Composição' })[key] || key}</small><b>{item.status === 'available' ? 'Disponível' : item.status === 'not_applicable' ? 'Não se aplica' : item.status === 'not_available' ? 'Não disponível' : item.status === 'suppressed' ? 'Suprimido' : 'Sem campo reconhecido'}</b><span>{item.reason || 'Campo reconhecido no recorte.'}</span></div>)}</div>}
  </div>;
}

function linearSlope(points) {
  if (points.length < 3) return null;
  const xs = points.map((_, index) => index);
  const ys = points.map(point => point.value);
  const xMean = xs.reduce((a, b) => a + b, 0) / xs.length;
  const yMean = ys.reduce((a, b) => a + b, 0) / ys.length;
  const numerator = xs.reduce((sum, x, index) => sum + (x - xMean) * (ys[index] - yMean), 0);
  const denominator = xs.reduce((sum, x) => sum + (x - xMean) ** 2, 0);
  return denominator ? numerator / denominator : 0;
}

function RadarPanel({ analytics, result }) {
  const base = [...(analytics?.byYear || [])].filter(item => Number.isFinite(Number(item.value)) && /^\d{4}$/.test(String(item.name))).sort((a, b) => Number(a.name) - Number(b.name));
  const withAverage = base.map((item, index) => {
    const window = base.slice(Math.max(0, index - 2), index + 1);
    return { ...item, movingAverage: window.length === 3 ? window.reduce((sum, value) => sum + Number(value.value), 0) / 3 : null };
  });
  const previous = base.at(-2);
  const latest = base.at(-1);
  const difference = latest && previous ? Number(latest.value) - Number(previous.value) : null;
  const variation = previous && Number(previous.value) !== 0 && difference !== null ? difference / Number(previous.value) * 100 : null;
  const slope = linearSlope(base.map(item => ({ value: Number(item.value) })));
  const trend = slope === null ? 'Dados insuficientes' : Math.abs(slope) < 0.000001 ? 'Estável na regressão descritiva' : slope > 0 ? 'Tendência linear crescente' : 'Tendência linear decrescente';
  const latestYear = latest ? String(latest.name) : null;
  return <div className="intel-radar-layout">
    <div className="intel-module-intro"><div><span className="intel-panel-kicker">ALTERAÇÕES OBSERVADAS</span><h3>Variações na série histórica disponível</h3><p>O radar descreve mudanças nas contagens da série consultada. Não confirma surtos, epidemias, causalidade ou previsão.</p></div><span className="intel-unit-tag">Análise descritiva</span></div>
    {base.length < 2 ? <EmptyPanel title="Série histórica insuficiente" description="São necessários pelo menos dois anos reconhecidos pela fonte para comparar variações. A ausência de períodos não é preenchida." /> : <>
      <div className="intel-radar-kpis">
        <div><small>Último ano no recorte</small><b>{latestYear}</b><span>{formatNumber(latest.value)} registros</span></div>
        <div className={difference > 0 ? 'is-up' : difference < 0 ? 'is-down' : ''}><small>Variação vs. ano anterior</small><b>{difference > 0 ? '+' : ''}{formatNumber(difference)}</b><span>{variation === null ? 'Percentual não calculável' : `${variation > 0 ? '+' : ''}${variation.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`}</span></div>
        <div><small>Direção linear</small><b>{trend}</b><span>Regressão descritiva sobre os anos observados</span></div>
      </div>
      <article className="intel-radar-chart">
        <div className="intel-chart-heading"><div><span className="intel-panel-kicker">SÉRIE E MÉDIA MÓVEL</span><h4>Contagens anuais e média móvel de 3 observações</h4></div></div>
        <ResponsiveContainer width="100%" height={300}>
          <AreaChart data={withAverage} margin={{ top: 10, right: 18, left: 4, bottom: 4 }}>
            <defs><linearGradient id="intelRadarFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#187f96" stopOpacity={0.28} /><stop offset="100%" stopColor="#187f96" stopOpacity={0.02} /></linearGradient></defs>
            <CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="name" /><YAxis tickFormatter={formatNumber} /><Tooltip formatter={(value, name) => [formatNumber(value), name === 'movingAverage' ? 'Média móvel (3)' : 'Registros']} />
            <Area type="monotone" dataKey="value" name="Registros" stroke="#187f96" fill="url(#intelRadarFill)" strokeWidth={2.5} />
            <Line type="monotone" dataKey="movingAverage" name="Média móvel (3)" stroke="#d28a39" strokeWidth={2.5} strokeDasharray="6 4" dot={false} connectNulls />
            {latest && <ReferenceLine x={latest.name} stroke="#d28a39" strokeDasharray="4 4" />}
          </AreaChart>
        </ResponsiveContainer>
      </article>
      <article className="intel-radar-table">
        <div className="intel-chart-heading"><div><span className="intel-panel-kicker">MUDANÇAS POR PERÍODO</span><h4>Comparação interanual</h4></div></div>
        <div className="intel-data-table-wrap"><table className="intel-data-table"><thead><tr><th>Ano</th><th>Registros</th><th>Diferença absoluta</th><th>Variação</th><th>Leitura</th></tr></thead><tbody>
          {base.map((item, index) => {
            const prev = base[index - 1];
            const delta = prev ? Number(item.value) - Number(prev.value) : null;
            const pct = prev && Number(prev.value) !== 0 ? delta / Number(prev.value) * 100 : null;
            return <tr key={item.name}><td>{item.name}</td><td>{formatNumber(item.value)}</td><td>{delta === null ? '—' : `${delta > 0 ? '+' : ''}${formatNumber(delta)}`}</td><td>{pct === null ? '—' : `${pct > 0 ? '+' : ''}${pct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`}</td><td>{delta === null ? 'Referência inicial' : delta > 0 ? 'Aumento observado' : delta < 0 ? 'Redução observada' : 'Sem variação'}</td></tr>;
          })}
        </tbody></table></div>
      </article>
      <div className="intel-method-note"><b>Limites da interpretação</b><span>{result?.scope?.complete === false ? 'A leitura utiliza uma série parcial e pode mudar após novas páginas. ' : ''}O ano mais recente pode estar incompleto. Média móvel e inclinação são descritivas; não são teste de significância nem critério oficial de surto.</span></div>
    </>}
  </div>;
}

export default function IntelligenceSuite({ result, resource, rows = [], filters = {} }) {
  const [activeTab, setActiveTab] = useState('atlas');
  const [selectedMapTerritory, setSelectedMapTerritory] = useState(null);
  const analytics = result?.analytics || {};
  const context = {
    sourceLabel: result?.source?.label || resource,
    referencePeriod: result?.source?.competence || 'não informada',
    competence: result?.source?.competence || 'não informada',
    measureLabel: analytics?.measureLabel || 'Registros',
    filters
  };
  const selectFromMap = useCallback(territory => {
    if (territory?.promote) {
      setSelectedMapTerritory(territory);
      setActiveTab('benchmark');
      return;
    }
    setSelectedMapTerritory(territory || null);
  }, []);
  const active = TABS.find(item => item.id === activeTab) || TABS[0];
  return <section className="intelligence-suite" aria-label="Ferramentas de inteligência epidemiológica">
    <header className="intel-suite-heading">
      <div><span className="intel-panel-kicker">CENTRO DE INVESTIGAÇÃO TERRITORIAL</span><h2>Inteligência epidemiológica</h2><p>Uma mesma consulta conecta mapa, tempo, comparação territorial, qualidade e tendências.</p></div>
      <div className="intel-suite-provenance"><span>Base ativa</span><b>{result?.source?.label || resource}</b><small>{result?.source?.competence || 'Período de referência não informado'}</small></div>
    </header>
    <nav className="intel-module-tabs" aria-label="Módulos analíticos">
      {TABS.map(tab => {
        const Icon = tab.icon;
        return <button type="button" key={tab.id} className={activeTab === tab.id ? 'active' : ''} aria-current={activeTab === tab.id ? 'page' : undefined} onClick={() => setActiveTab(tab.id)}>
          <Icon size={17} /><span><b>{tab.label}</b><small>{tab.note}</small></span>
        </button>;
      })}
    </nav>
    <div className="intel-module-content" key={activeTab}>
      <div className="intel-active-module-label"><span>{active.label}</span><small>Filtros compartilhados · {Object.keys(filters || {}).filter(key => String(filters[key] ?? '').trim()).length} aplicados</small></div>
      {activeTab === 'atlas' && <AtlasPanel rows={rows} context={context} onTerritorySelect={selectFromMap} selectedTerritory={selectedMapTerritory} />}
      {activeTab === 'calendar' && <CalendarPanel analytics={analytics} result={result} rows={rows} />}
      {activeTab === 'benchmark' && <BenchmarkPanel rows={rows} analytics={analytics} selectedMapTerritory={selectedMapTerritory} onTerritorySelect={selectFromMap} />}
      {activeTab === 'quality' && <QualityPanel result={result} analytics={analytics} rows={rows} />}
      {activeTab === 'radar' && <RadarPanel analytics={analytics} result={result} />}
    </div>
  </section>;
}
