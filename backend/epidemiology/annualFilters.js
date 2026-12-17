import { z } from 'zod';

export const EPIDEMIOLOGY_DISEASES = ['dengue', 'chikungunya', 'zika'];
export const EPIDEMIOLOGY_YEARS = [2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026];
export const BRAZIL_UFS = ['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'];
const IBGE_STATE_PREFIX_TO_UF = {'11':'RO','12':'AC','13':'AM','14':'RR','15':'PA','16':'AP','17':'TO','21':'MA','22':'PI','23':'CE','24':'RN','25':'PB','26':'PE','27':'AL','28':'SE','29':'BA','31':'MG','32':'ES','33':'RJ','35':'SP','41':'PR','42':'SC','43':'RS','50':'MS','51':'MT','52':'GO','53':'DF'};

const querySchema = z.object({
  doenca: z.enum(EPIDEMIOLOGY_DISEASES).optional(),
  doencas: z.string().optional(),
  ano: z.coerce.number().int().min(2019).max(2026).optional(),
  anos: z.string().optional(),
  nivel: z.enum(['state','municipality']).optional(),
  uf: z.string().trim().transform(value => value.toUpperCase()).pipe(z.enum(BRAZIL_UFS)).optional(),
  codigo_municipio: z.string().trim().regex(/^\d{7}$/, 'O código municipal deve conter sete dígitos IBGE.').optional(),
  pagina: z.coerce.number().int().min(1).max(100000).default(1),
  limite: z.coerce.number().int().min(1).max(500).default(200)
});

function invalidFilters(message, code = 'INVALID_ANNUAL_FILTERS') {
  return Object.assign(new Error(message), { status: 400, code });
}

function splitList(value, label, allowed, max) {
  const items = [...new Set(value.split(',').map(item => item.trim()).filter(Boolean))];
  if (!items.length || items.length > max) throw invalidFilters(`Informe de 1 a ${max} valores válidos para ${label}.`);
  const invalid = items.find(item => !allowed.includes(item));
  if (invalid !== undefined) throw invalidFilters(`Valor inválido em ${label}: ${invalid}.`);
  return items;
}

function queryValues(query = {}) {
  return Object.fromEntries(Object.entries(query)
    .filter(([key]) => !['_vercel_share','_refresh'].includes(key))
    .map(([key,value]) => [key, Array.isArray(value) ? value[0] : String(value)]));
}

/** Validação canônica compartilhada por todas as consultas anuais. */
export function parseAnnualFilters(query = {}) {
  const parsed = querySchema.safeParse(queryValues(query));
  if (!parsed.success) throw invalidFilters(parsed.error.issues[0]?.message || 'Filtros epidemiológicos inválidos.');
  const value = parsed.data;

  if (value.doenca && value.doencas) throw invalidFilters('Use doenca ou doencas, não os dois parâmetros juntos.');
  if (value.ano !== undefined && value.anos) throw invalidFilters('Use ano ou anos, não os dois parâmetros juntos.');

  const doencas = value.doencas
    ? splitList(value.doencas, 'doencas', EPIDEMIOLOGY_DISEASES, EPIDEMIOLOGY_DISEASES.length)
    : [value.doenca || 'dengue'];
  const anos = value.anos
    ? splitList(value.anos, 'anos', EPIDEMIOLOGY_YEARS.map(String), EPIDEMIOLOGY_YEARS.length).map(Number)
    : [value.ano ?? 2025];

  const nivel = value.nivel || (value.codigo_municipio ? 'municipality' : 'state');
  if (value.codigo_municipio && nivel !== 'municipality') throw invalidFilters('codigo_municipio só pode ser usado com nivel=municipality.');
  if (nivel === 'municipality' && !value.uf && !value.codigo_municipio) {
    throw invalidFilters('Para consultar municípios, informe uf ou codigo_municipio.', 'MUNICIPALITY_FILTER_REQUIRED');
  }
  if (value.codigo_municipio && value.uf) {
    const expectedUf = IBGE_STATE_PREFIX_TO_UF[value.codigo_municipio.slice(0,2)];
    if (!expectedUf || expectedUf !== value.uf) throw invalidFilters('A UF informada não corresponde ao código IBGE do município.', 'MUNICIPALITY_UF_MISMATCH');
  }

  return {
    doencas, anos, nivel,
    ...(value.uf ? { uf: value.uf } : {}),
    ...(value.codigo_municipio ? { codigo_municipio: value.codigo_municipio } : {}),
    pagina: value.pagina, limite: value.limite
  };
}

export function annualFiltersForResponse(filters) {
  return {
    ...(filters.doencas.length === 1 ? { doenca: filters.doencas[0] } : {}),
    doencas: filters.doencas,
    ...(filters.anos.length === 1 ? { ano: filters.anos[0] } : {}),
    anos: filters.anos,
    nivel: filters.nivel,
    ...(filters.uf ? { uf: filters.uf } : {}),
    ...(filters.codigo_municipio ? { codigo_municipio: filters.codigo_municipio } : {}),
    pagina: filters.pagina,
    limite: filters.limite
  };
}
