import { getField } from '../geo3d/territorialData.js';
import { buildSafeCsv } from '../../../shared/csv.js';
export function formatDate(value) {
  if (!value) return 'Não informada';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString('pt-BR');
}
export function formatNumber(value) {
  return Number(value || 0).toLocaleString('pt-BR');
}
export function recordsFrom(result) {
  return Array.isArray(result?.records) ? result.records : [];
}
export function numericCoordinate(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(String(value).replace(',', '.'));
  return Number.isFinite(number) ? number : null;
}
export function facilityPoint(row, index) {
  const lat = numericCoordinate(getField(row, ['latitude', 'lat', 'nu_latitude', 'co_latitude', 'vl_latitude', 'lat_estabelecimento', 'latitude_estabelecimento_decimo_grau']));
  const lng = numericCoordinate(getField(row, ['longitude', 'lng', 'lon', 'nu_longitude', 'co_longitude', 'vl_longitude', 'long_estabelecimento', 'longitude_estabelecimento_decimo_grau']));
  if (lat === null || lng === null || lat < -34 || lat > 6 || lng < -75 || lng > -32) return null;
  return {
    id: String(getField(row, ['codigo_cnes', 'codigo_estabelecimento_saude', 'cnes', 'co_cnes', 'nu_cnes', 'id']) ?? index),
    name: String(getField(row, ['nome_fantasia', 'nome_razao_social', 'nome_estabelecimento', 'no_fantasia', 'nome', 'ds_nome']) ?? 'Estabelecimento sem nome informado'),
    category: String(getField(row, ['tipo_unidade', 'ds_tipo_unidade', 'descricao_tipo_unidade', 'codigo_tipo_unidade', 'categoria']) ?? 'Estabelecimento de saúde'),
    city: String(getField(row, ['municipio', 'no_municipio', 'nome_municipio', 'codigo_municipio', 'cidade']) ?? 'Município não informado'),
    uf: String(getField(row, ['uf', 'sg_uf', 'codigo_uf', 'estado']) ?? ''),
    lat, lng, raw: row
  };
}
export function downloadCsv(rows, name = 'acolhesus-consulta.csv', metadata = {}) {
  if (!rows.length) return;
  const blob = new Blob(['\ufeff', buildSafeCsv(rows, metadata)], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
