import { useMemo } from 'react';
import { Info } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatNumber } from '../../lib/data.js';

const YEARS = Array.from({ length: 8 }, (_, index) => 2019 + index);
const COLORS = ['#147f9a', '#d18b35', '#7c6eb3', '#24836c', '#bd4e65', '#5576b8', '#8a6b32', '#397d91'];
const numberOrNull = value => value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Number(value);

function valueForYear(rows, config, year) {
  const selected = rows.filter(row => {
    if (Number(row.reference_year) !== year || String(row.disease).toLowerCase() !== String(config.disease).toLowerCase()) return false;
    if (config.territory === 'country') return row.territory_level === 'state';
    if (config.territory === 'state') return row.territory_level === 'state'
      && String(row.state_uf || '').toUpperCase() === String(config.uf || '').toUpperCase();
    if (config.territory === 'municipality') return row.territory_level === 'municipality'
      && (String(row.territory_code) === String(config.municipalityCode)
        || String(row.ibge_municipality_code || '') === String(config.municipalityCode));
    if (config.territory === 'municipalities-uf') return row.territory_level === 'municipality'
      && String(row.state_uf || '').toUpperCase() === String(config.uf || '').toUpperCase();
    return false;
  });
  if (!selected.length) return null;
  const values = selected.map(row => numberOrNull(row.probable_cases));
  if (values.some(value => value === null)) return null;
  return values.reduce((sum, value) => sum + value, 0);
}

export default function AnnualTrendChart({ series = [], loading = false, error = '' }) {
  const chart = useMemo(() => {
    const data = YEARS.map(year => {
      const point = { year: String(year) };
      series.forEach((item, index) => {
        point[item.id || ('series-' + index)] = valueForYear(item.rows || [], item, year);
      });
      return point;
    });
    return { data, hasValues: data.some(point => series.some((item, index) => point[item.id || ('series-' + index)] !== null)) };
  }, [series]);

  return <article className="annual-chart-card annual-trend-chart">
    <header><div><h3>Evolução histórica</h3><p>Casos prováveis por ano, de 2019 a 2026. O ano selecionado nos filtros não limita esta série histórica.</p></div></header>
    {loading ? <div className="annual-chart-empty">Carregando a série histórica…</div>
      : error ? <div className="annual-chart-empty" role="status"><Info size={18}/><span>{error}</span></div>
      : !chart.hasValues ? <div className="annual-chart-empty"><Info size={18}/><span>Não há valores publicados suficientes para montar a evolução histórica deste recorte.</span></div>
      : <>
        <div className="annual-chart-series-legend">{series.map((item, index) => <span key={item.id || index}><i style={{ background: item.color || COLORS[index % COLORS.length] }}/>{item.label}</span>)}</div>
        <div className="annual-chart-plot">
          <ResponsiveContainer width="100%" height={320}>
            <LineChart data={chart.data} margin={{ top: 12, right: 20, bottom: 8, left: 8 }}>
              <CartesianGrid strokeDasharray="3 3"/>
              <XAxis dataKey="year"/>
              <YAxis tickFormatter={formatNumber}/>
              <Tooltip formatter={(value, key) => [value === null ? 'Indisponível' : formatNumber(value) + ' casos', series.find((item, index) => (item.id || ('series-' + index)) === key)?.label || key]} labelFormatter={year => 'Ano ' + year + (String(year) === '2026' ? ' · parcial' : '')}/>
              {series.map((item, index) => <Line key={item.id || index} type="monotone" dataKey={item.id || ('series-' + index)} name={item.label} stroke={item.color || COLORS[index % COLORS.length]} strokeWidth={2.8} strokeOpacity={1} connectNulls={false} dot={{ r: 4, fill: item.color || COLORS[index % COLORS.length], stroke: "var(--surface)", strokeWidth: 1.5 }} activeDot={{ r: 6 }} isAnimationActive={false}/>)}
            </LineChart>
          </ResponsiveContainer>
        </div>
        <p className="annual-chart-note">Anos sem valor publicado permanecem sem ponto na linha. 2026 contém dados parciais.</p>
      </>}
  </article>;
}
