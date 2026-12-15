export const RESOURCE_SECTIONS = {
  map: ['cnesEstablishments', 'ubs', 'hospitalsBeds'],
  network: ['ubs', 'cnesEstablishments', 'hospitalsBeds', 'cnesBeds', 'cnesEquipment'],
  epidemiology: ['dengue', 'chikungunya', 'zika'],
  vaccination: ['vaccination2025', 'vaccination2026']
};

const SYSTEM_PARAMETERS = new Set(['limit', 'offset', 'pagina', 'campos']);
const BASIC_FILTER_ORDER = {
  cnesEstablishments: ['codigo_uf', 'status'],
  ubs: [],
  hospitalsBeds: ['uf'],
  cnesBeds: ['co_ibge', 'nu_comp'],
  cnesEquipment: ['co_ibge', 'nu_comp'],
  // O código municipal é um filtro avançado: na consulta inicial, priorizamos
  // uma página mais ampla para evitar suprimir todos os grupos pequenos.
  dengue: [],
  zika: ['nu_ano'],
  chikungunya: ['nu_ano'],
  vaccination2025: ['uf_estabelecimento', 'uf_paciente'],
  vaccination2026: []
};

export const PARAMETER_LABELS = {
  codigo_uf: 'Estado', status: 'Situação do estabelecimento',
  codigo_municipio: 'Código IBGE do município', codigo_tipo_unidade: 'Tipo de unidade (código)',
  estabelecimento_possui_centro_cirurgico: 'Possui centro cirúrgico?',
  estabelecimento_possui_centro_obstetrico: 'Possui centro obstétrico?',
  data_atualizacao: 'Atualizado a partir de', uf: 'Estado',
  uf_estabelecimento: 'UF do estabelecimento', uf_paciente: 'UF do paciente',
  nu_ano: 'Ano da notificação', sg_uf: 'UF de residência', id_municip: 'Código IBGE do município',
  co_ibge: 'Código IBGE do município', nu_comp: 'Competência (AAAA-MM)',
  co_cnes: 'Código CNES do estabelecimento'
};

const UF_NAMES_BY_CODE = {
  '11': 'Rondônia', '12': 'Acre', '13': 'Amazonas', '14': 'Roraima', '15': 'Pará', '16': 'Amapá', '17': 'Tocantins',
  '21': 'Maranhão', '22': 'Piauí', '23': 'Ceará', '24': 'Rio Grande do Norte', '25': 'Paraíba', '26': 'Pernambuco', '27': 'Alagoas',
  '28': 'Sergipe', '29': 'Bahia', '31': 'Minas Gerais', '32': 'Espírito Santo', '33': 'Rio de Janeiro', '35': 'São Paulo',
  '41': 'Paraná', '42': 'Santa Catarina', '43': 'Rio Grande do Sul', '50': 'Mato Grosso do Sul', '51': 'Mato Grosso',
  '52': 'Goiás', '53': 'Distrito Federal'
};
const UF_NAMES_BY_ABBR = {
  RO: 'Rondônia', AC: 'Acre', AM: 'Amazonas', RR: 'Roraima', PA: 'Pará', AP: 'Amapá', TO: 'Tocantins',
  MA: 'Maranhão', PI: 'Piauí', CE: 'Ceará', RN: 'Rio Grande do Norte', PB: 'Paraíba', PE: 'Pernambuco', AL: 'Alagoas',
  SE: 'Sergipe', BA: 'Bahia', MG: 'Minas Gerais', ES: 'Espírito Santo', RJ: 'Rio de Janeiro', SP: 'São Paulo',
  PR: 'Paraná', SC: 'Santa Catarina', RS: 'Rio Grande do Sul', MS: 'Mato Grosso do Sul', MT: 'Mato Grosso', GO: 'Goiás', DF: 'Distrito Federal'
};
export function stateDisplayName(value) {
  const raw = String(value ?? '').trim().toUpperCase();
  const digits = raw.replace(/\D/g, '');
  const code = digits ? digits.slice(-2).padStart(2, '0') : null;
  const abbreviation = UF_OPTIONS.find(([ufCode]) => ufCode === code)?.[1] || raw;
  const name = (code && UF_NAMES_BY_CODE[code]) || UF_NAMES_BY_ABBR[raw];
  return name ? `${name} (${abbreviation})` : String(value ?? 'UF não identificada');
}

const UF_OPTIONS = [
  ['12', 'AC'], ['27', 'AL'], ['13', 'AM'], ['16', 'AP'], ['29', 'BA'], ['23', 'CE'],
  ['53', 'DF'], ['32', 'ES'], ['52', 'GO'], ['21', 'MA'], ['31', 'MG'], ['50', 'MS'],
  ['51', 'MT'], ['15', 'PA'], ['25', 'PB'], ['26', 'PE'], ['22', 'PI'], ['41', 'PR'],
  ['33', 'RJ'], ['24', 'RN'], ['11', 'RO'], ['14', 'RR'], ['43', 'RS'], ['42', 'SC'],
  ['28', 'SE'], ['35', 'SP'], ['17', 'TO']
];

function isDateParameter(parameter) {
  return parameter.format === 'date'
    || parameter.name === 'data_atualizacao'
    || /YYYY-MM-DD/i.test(String(parameter.description || ''));
}

function parameterLabel(parameter) {
  return PARAMETER_LABELS[parameter.name] || parameter.description || parameter.name;
}

export function splitQueryFields(resource, schema) {
  const queryFields = (Array.isArray(schema?.parameters) ? schema.parameters : []).filter(parameter =>
    parameter.in === 'query' && !SYSTEM_PARAMETERS.has(parameter.name)
  );

  // O endpoint DEMAS de Dengue não oferece filtro anual.
  const visibleFields = resource === 'dengue'
    ? queryFields.filter(parameter => parameter.name !== 'nu_ano')
    : queryFields;
  const preferred = BASIC_FILTER_ORDER[resource] || visibleFields.slice(0, 2).map(parameter => parameter.name);
  const byName = new Map(visibleFields.map(parameter => [parameter.name, parameter]));
  const basic = preferred.map(name => byName.get(name)).filter(Boolean);
  const basicNames = new Set(basic.map(parameter => parameter.name));
  const advanced = visibleFields.filter(parameter => !basicNames.has(parameter.name));
  return { basic, advanced };
}

export function displaySavedFilters(filters = {}) {
  const next = { ...filters };
  if (typeof next.data_atualizacao === 'string' && /^\d{8}$/.test(next.data_atualizacao)) {
    next.data_atualizacao = `${next.data_atualizacao.slice(0, 4)}-${next.data_atualizacao.slice(4, 6)}-${next.data_atualizacao.slice(6, 8)}`;
  }
  return next;
}

export function stripUnsupportedYearFilter(resource, filters = {}) {
  const normalized = { ...filters };
  if (resource === 'dengue') delete normalized.nu_ano;
  return normalized;
}

export function validateVisibleFilters(params, schema, resource) {
  if (['zika', 'chikungunya'].includes(resource) && params.nu_ano) {
    const yearParameter = schema?.parameters?.find(parameter => parameter.name === 'nu_ano');
    const minimum = Number(yearParameter?.minimum);
    const maximum = Number.isInteger(yearParameter?.maximum) ? Number(yearParameter.maximum) : new Date().getFullYear();
    const year = Number(params.nu_ano);
    if (!/^\d{4}$/.test(String(params.nu_ano)) || !Number.isInteger(year)
      || !Number.isInteger(minimum) || year < minimum || year > maximum) {
      const disease = resource === 'zika' ? 'Zika' : 'Chikungunya';
      return minimum === maximum
        ? `Para ${disease}, o único ano disponível para filtro é ${minimum}.`
        : `Para ${disease}, selecione um ano entre ${minimum} e ${maximum}.`;
    }
  }
  const dateField = (schema?.parameters || []).find(parameter => isDateParameter(parameter) && params[parameter.name]);
  if (dateField) {
    const value = String(params[dateField.name]);
    const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const date = match ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))) : null;
    if (!match || date.getUTCFullYear() !== Number(match[1]) || date.getUTCMonth() !== Number(match[2]) - 1 || date.getUTCDate() !== Number(match[3])) {
      return `A data precisa estar no formato AAAA-MM-DD. Exemplo: 2026-01-05.`;
    }
  }
  return '';
}

export function QueryField({ parameter, value, onChange }) {
  const label = parameterLabel(parameter);
  const id = `param-${parameter.name}`;
  const isUfCode = parameter.name === 'codigo_uf';
  const isUfAcronym = ['uf', 'uf_estabelecimento', 'uf_paciente', 'sg_uf'].includes(parameter.name);
  const enumValue = parameter.enum?.map(String) || null;
  const enumLabels = parameter.name === 'status'
    ? { '0': 'Inativo', '1': 'Ativo' }
    : ['estabelecimento_possui_centro_cirurgico', 'estabelecimento_possui_centro_obstetrico'].includes(parameter.name)
      ? { '0': 'Não', '1': 'Sim' } : {};
  const options = parameter.name === 'nu_ano'
    ? Array.from({ length: Math.max(0, Number(parameter.maximum || new Date().getFullYear()) - Number(parameter.minimum || 2000) + 1) }, (_, index) => {
      const year = String(Number(parameter.maximum || new Date().getFullYear()) - index);
      return [year, year];
    })
    : isUfCode
      ? UF_OPTIONS.map(([code, sigla]) => [code, `${sigla} (${code})`])
      : isUfAcronym ? UF_OPTIONS.map(([, sigla]) => [sigla, sigla])
        : enumValue?.map(item => [item, enumLabels[item] || item]);
  const inputType = isDateParameter(parameter) ? 'date'
    : ['integer', 'number'].includes(parameter.type) ? 'number' : 'text';
  return <div className="field-wrap" key={`${parameter.in}-${parameter.name}`}>
    <label htmlFor={id}>{label}{parameter.required ? ' *' : ''}</label>
    {options ? <select id={id} className="form-select" value={value || ''} onChange={event => onChange(parameter.name, event.target.value)}>
      <option value="">Todos</option>
      {options.map(([optionValue, optionLabel]) => <option key={optionValue} value={optionValue}>{optionLabel}</option>)}
    </select> : <input
      id={id}
      className="form-control"
      type={inputType}
      inputMode={inputType === 'number' ? 'numeric' : undefined}
      min={parameter.minimum ?? undefined}
      max={parameter.maximum ?? undefined}
      step={parameter.type === 'integer' ? '1' : parameter.type === 'number' ? 'any' : undefined}
      placeholder={inputType === 'date' ? 'AAAA-MM-DD' : parameter.name === 'id_municip' || parameter.name === 'codigo_municipio' || parameter.name === 'co_ibge' ? 'Ex.: 2927408' : 'Digite para filtrar'}
      value={value || ''}
      onChange={event => onChange(parameter.name, event.target.value)}
    />}
    {parameter.name === 'codigo_municipio' || parameter.name === 'id_municip' || parameter.name === 'co_ibge'
      ? <small className="field-hint">Use o código IBGE do município. Este filtro é opcional.</small> : null}
    {isDateParameter(parameter) ? <small className="field-hint">A data é escolhida no calendário e enviada no formato exigido pela fonte oficial.</small> : null}
  </div>;
}
