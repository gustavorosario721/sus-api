// Identificadores oficiais do IBGE para as Unidades da Federação.
// Código IBGE de 2 dígitos, sigla e nome conforme a Tabela de Unidades da Federação.
export const UF_TABLE = [
  { code: '11', sigla: 'RO', nome: 'Rondônia' }, { code: '12', sigla: 'AC', nome: 'Acre' },
  { code: '13', sigla: 'AM', nome: 'Amazonas' }, { code: '14', sigla: 'RR', nome: 'Roraima' },
  { code: '15', sigla: 'PA', nome: 'Pará' }, { code: '16', sigla: 'AP', nome: 'Amapá' },
  { code: '17', sigla: 'TO', nome: 'Tocantins' }, { code: '21', sigla: 'MA', nome: 'Maranhão' },
  { code: '22', sigla: 'PI', nome: 'Piauí' }, { code: '23', sigla: 'CE', nome: 'Ceará' },
  { code: '24', sigla: 'RN', nome: 'Rio Grande do Norte' }, { code: '25', sigla: 'PB', nome: 'Paraíba' },
  { code: '26', sigla: 'PE', nome: 'Pernambuco' }, { code: '27', sigla: 'AL', nome: 'Alagoas' },
  { code: '28', sigla: 'SE', nome: 'Sergipe' }, { code: '29', sigla: 'BA', nome: 'Bahia' },
  { code: '31', sigla: 'MG', nome: 'Minas Gerais' }, { code: '32', sigla: 'ES', nome: 'Espírito Santo' },
  { code: '33', sigla: 'RJ', nome: 'Rio de Janeiro' }, { code: '35', sigla: 'SP', nome: 'São Paulo' },
  { code: '41', sigla: 'PR', nome: 'Paraná' }, { code: '42', sigla: 'SC', nome: 'Santa Catarina' },
  { code: '43', sigla: 'RS', nome: 'Rio Grande do Sul' }, { code: '50', sigla: 'MS', nome: 'Mato Grosso do Sul' },
  { code: '51', sigla: 'MT', nome: 'Mato Grosso' }, { code: '52', sigla: 'GO', nome: 'Goiás' },
  { code: '53', sigla: 'DF', nome: 'Distrito Federal' }
];

const BY_CODE = new Map(UF_TABLE.map(uf => [uf.code, uf]));
const BY_SIGLA = new Map(UF_TABLE.map(uf => [uf.sigla, uf]));

// Mapeamento sigla → código, usado para associar registros que trazem apenas a UF.
export const UF_CODE_BY_SIGLA = Object.fromEntries(UF_TABLE.map(uf => [uf.sigla, uf.code]));

export function ufByCode(code) {
  return BY_CODE.get(String(code ?? '').replace(/\D/g, '').padStart(2, '0')) || null;
}

export function ufBySigla(sigla) {
  return BY_SIGLA.get(String(sigla ?? '').trim().toUpperCase()) || null;
}

/** Código IBGE de 2 dígitos a partir de uma feição de UF (propriedades da malha). */
export function stateCodeFromFeature(feature) {
  const properties = feature?.properties || {};
  const raw = properties.codarea ?? properties.CD_UF ?? properties.cd_uf ?? feature?.id ?? properties.id;
  const digits = String(raw ?? '').replace(/\D/g, '');
  return digits ? digits.slice(-2).padStart(2, '0') : null;
}

/** Código IBGE de 7 dígitos a partir de uma feição municipal; null se não for válido. */
export function municipalityCodeFromFeature(feature) {
  const properties = feature?.properties || {};
  const raw = properties.codarea ?? properties.CD_MUN ?? properties.cd_mun ?? feature?.id;
  const digits = String(raw ?? '').replace(/\D/g, '');
  return digits.length === 7 ? digits : null;
}

export function ufFromMunicipalityCode(code) {
  return String(code).slice(0, 2);
}
