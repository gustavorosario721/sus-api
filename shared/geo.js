// Unidades da Federação do IBGE: código numérico (2 dígitos) e sigla oficial.
// Somente estes códigos são reconhecidos; qualquer outro valor resulta em null,
// nunca em uma UF presumida.
export const UF_BY_CODE = Object.freeze({
  '11': 'RO', '12': 'AC', '13': 'AM', '14': 'RR', '15': 'PA', '16': 'AP', '17': 'TO',
  '21': 'MA', '22': 'PI', '23': 'CE', '24': 'RN', '25': 'PB', '26': 'PE', '27': 'AL',
  '28': 'SE', '29': 'BA', '31': 'MG', '32': 'ES', '33': 'RJ', '35': 'SP',
  '41': 'PR', '42': 'SC', '43': 'RS', '50': 'MS', '51': 'MT', '52': 'GO', '53': 'DF'
});

const ABBREVIATIONS = new Set(Object.values(UF_BY_CODE));

// Normaliza uma UF informada como sigla ("ba", "BA") ou código ("29", 29).
// Retorna sempre a sigla canônica, para que a mesma UF não se divida em duas chaves.
export function ufAbbreviation(value) {
  if (value === null || value === undefined) return null;
  const raw = String(value).trim().toUpperCase();
  if (ABBREVIATIONS.has(raw)) return raw;
  if (/^\d{1,2}$/.test(raw)) return UF_BY_CODE[raw.padStart(2, '0')] ?? null;
  return null;
}

// Deriva a UF a partir do código municipal IBGE. Aceita 7 dígitos (com dígito
// verificador) e 6 dígitos (formato sem dígito verificador, usado em algumas
// bases do CNES). Os dois primeiros dígitos são sempre o código da UF.
export function ufFromMunicipalityCode(value) {
  const digits = String(value ?? '').trim();
  if (!/^\d{6,7}$/.test(digits)) return null;
  return UF_BY_CODE[digits.slice(0, 2)] ?? null;
}
