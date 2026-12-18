import { useMemo } from 'react';
import { Info } from 'lucide-react';
import { formatNumber } from '../../lib/data.js';

const YEARS = Array.from({ length: 8 }, (_, index) => 2019 + index);
const COLORS = ['#147f9a', '#d18b35', '#7c6eb3', '#24836c', '#bd4e65', '#5576b8', '#8a6b32', '#397d91'];
const numberOrNull = value => value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Number(value);
const WIDTH = 900;
const HEIGHT = 330;
const MARGIN = { top: 18, right: 26, bottom: 44, left: 82 };
const PLOT_WIDTH = WIDTH - MARGIN.left - MARGIN.right;
const PLOT_HEIGHT = HEIGHT - MARGIN.top - MARGIN.bottom;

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

function niceStep(maxValue) {
  if (!(maxValue > 0)) return 1;
  const raw = maxValue / 4;
  const magnitude = Math.pow(10, Math.floor(Math.log10(raw)));
  return Math.ceil(raw / magnitude) * magnitude;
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
    const values = data.flatMap(point => series
      .map((item, index) => numberOrNull(point[item.id || ('series-' + index)]))
      .filter(value => value !== null));
    const maxValue = Math.max(0, ...values);
    const step = niceStep(maxValue);
    const yMax = Math.max(step * 4, step);
    const ticks = Array.from({ length: 5 }, (_, index) => index * step);
    const plotted = series.map((item, index) => {
      const key = item.id || ('series-' + index);
      const points = data.map((point, yearIndex) => {
        const value = numberOrNull(point[key]);
        if (value === null) return null;
        return {
          year: YEARS[yearIndex],
          value,
          x: MARGIN.left + yearIndex * PLOT_WIDTH / (YEARS.length - 1),
          y: MARGIN.top + PLOT_HEIGHT - value / yMax * PLOT_HEIGHT
        };
      });
      const segments = [];
      let segment = [];
      points.forEach(point => {
        if (!point) {
          if (segment.length) segments.push(segment);
          segment = [];
        } else segment.push(point);
      });
      if (segment.length) segments.push(segment);
      const path = segments.map(part => part.map((point, pointIndex) =>
        (pointIndex === 0 ? 'M' : 'L') + point.x.toFixed(2) + ',' + point.y.toFixed(2)
      ).join(' ')).join(' ');
      return { ...item, key, color: item.color || COLORS[index % COLORS.length], points: points.filter(Boolean), path };
    });
    return { plotted, ticks, yMax, hasValues: values.length > 0 };
  }, [series]);

  return <article className="annual-chart-card annual-trend-chart">
    <header><div><h3>Evolução histórica</h3><p>Casos prováveis por ano, de 2019 a 2026. O ano selecionado nos filtros não limita esta série histórica.</p></div></header>
    {loading ? <div className="annual-chart-empty">Carregando a série histórica…</div>
      : error ? <div className="annual-chart-empty" role="status"><Info size={18}/><span>{error}</span></div>
      : !chart.hasValues ? <div className="annual-chart-empty"><Info size={18}/><span>Não há valores publicados suficientes para montar a evolução histórica deste recorte.</span></div>
      : <>
        <div className="annual-chart-series-legend">{chart.plotted.map((item, index) => <span key={item.key}><i style={{ background: item.color }}/>{item.label}</span>)}</div>
        <div className="annual-chart-plot annual-trend-plot">
          <svg className="annual-trend-svg" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label="Gráfico de linhas com casos prováveis por ano, de 2019 a 2026">
            {chart.ticks.map(tick => {
              const y = MARGIN.top + PLOT_HEIGHT - tick / chart.yMax * PLOT_HEIGHT;
              return <g key={tick}>
                <line x1={MARGIN.left} x2={WIDTH - MARGIN.right} y1={y} y2={y} stroke="var(--line)" strokeWidth="1"/>
                <text x={MARGIN.left - 12} y={y + 4} textAnchor="end" fill="var(--muted)" fontSize="13">{formatNumber(tick)}</text>
              </g>;
            })}
            <line x1={MARGIN.left} x2={WIDTH - MARGIN.right} y1={MARGIN.top + PLOT_HEIGHT} y2={MARGIN.top + PLOT_HEIGHT} stroke="var(--line)" strokeWidth="1"/>
            {YEARS.map((year, index) => {
              const x = MARGIN.left + index * PLOT_WIDTH / (YEARS.length - 1);
              return <text key={year} x={x} y={HEIGHT - 13} textAnchor="middle" fill="var(--muted)" fontSize="13">{year}</text>;
            })}
            {chart.plotted.map(item => <g key={item.key} className="annual-trend-series">
              {item.path && <path d={item.path} fill="none" stroke={item.color} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>}
              {item.points.map(point => <circle key={point.year} cx={point.x} cy={point.y} r="5" fill={item.color} stroke="var(--surface)" strokeWidth="2">
                <title>{item.label} · {point.year}: {formatNumber(point.value)} casos</title>
              </circle>)}
            </g>)}
          </svg>
        </div>
        <p className="annual-chart-note">Anos sem valor publicado permanecem sem ponto na linha. 2026 contém dados parciais.</p>
      </>}
  </article>;
}
