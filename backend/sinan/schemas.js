const ONLINE_FIELDS = `TP_NOT ID_AGRAVO DT_NOTIFIC SEM_NOT NU_ANO SG_UF_NOT ID_MUNICIP ID_REGIONA ID_UNIDADE DT_SIN_PRI SEM_PRI ANO_NASC NU_IDADE_N CS_SEXO CS_GESTANT CS_RACA CS_ESCOL_N SG_UF ID_MN_RESI ID_RG_RESI ID_PAIS DT_INVEST ID_OCUPA_N FEBRE MIALGIA CEFALEIA EXANTEMA VOMITO NAUSEA DOR_COSTAS CONJUNTVIT ARTRITE ARTRALGIA PETEQUIA_N LEUCOPENIA LACO DOR_RETRO DIABETES HEMATOLOG HEPATOPAT RENAL HIPERTENSA ACIDO_PEPT AUTO_IMUNE DT_CHIK_S1 DT_CHIK_S2 DT_PRNT RES_CHIKS1 RES_CHIKS2 RESUL_PRNT DT_SORO RESUL_SORO DT_NS1 RESUL_NS1 DT_VIRAL RESUL_VI_N DT_PCR RESUL_PCR_ SOROTIPO HISTOPA_N IMUNOH_N HOSPITALIZ DT_INTERNA UF MUNICIPIO TPAUTOCTO COUFINF COPAISINF COMUNINF CLASSI_FIN CRITERIO DOENCA_TRA CLINC_CHIK EVOLUCAO DT_OBITO DT_ENCERRA ALRM_HIPOT ALRM_PLAQ ALRM_VOM ALRM_SANG ALRM_HEMAT ALRM_ABDOM ALRM_LETAR ALRM_HEPAT ALRM_LIQ DT_ALRM GRAV_PULSO GRAV_CONV GRAV_ENCH GRAV_INSUF GRAV_TAQUI GRAV_EXTRE GRAV_HIPOT GRAV_HEMAT GRAV_MELEN GRAV_METRO GRAV_SANG GRAV_AST GRAV_MIOC GRAV_CONSC GRAV_ORGAO DT_GRAV MANI_HEMOR EPISTAXE GENGIVO METRO PETEQUIAS HEMATURA SANGRAM LACO_N PLASMATICO EVIDENCIA PLAQ_MENOR CON_FHD COMPLICA`.split(' ');
const DENGUE_FIELDS = [...ONLINE_FIELDS, 'TP_SISTEMA', 'NDUPLIC_N', 'DT_DIGITA', 'CS_FLXRET', 'FLXRECEBI', 'MIGRADO_W'];
const CHIKUNGUNYA_FIELDS = [...ONLINE_FIELDS, 'NU_LOTE_I', 'TP_SISTEMA', 'NDUPLIC_N', 'DT_DIGITA', 'CS_FLXRET', 'FLXRECEBI', 'MIGRADO_W'];
const ZIKA_FIELDS = `TP_NOT ID_AGRAVO DT_NOTIFIC SEM_NOT NU_ANO SG_UF_NOT ID_MUNICIP ID_REGIONA ID_UNIDADE DT_SIN_PRI SEM_PRI ANO_NASC NU_IDADE_N CS_SEXO CS_GESTANT CS_RACA CS_ESCOL_N SG_UF ID_MN_RESI ID_RG_RESI ID_PAIS NDUPLIC_N IN_VINCULA DT_INVEST ID_OCUPA_N CLASSI_FIN CRITERIO TPAUTOCTO COUFINF COPAISINF COMUNINF DOENCA_TRA EVOLUCAO DT_OBITO DT_ENCERRA DT_DIGITA TP_SISTEMA TPUNINOT`.split(' ');

const DENGUE_DATES = `DT_NOTIFIC DT_SIN_PRI DT_INVEST DT_CHIK_S1 DT_CHIK_S2 DT_PRNT DT_SORO DT_NS1 DT_VIRAL DT_PCR DT_INTERNA DT_OBITO DT_ENCERRA DT_ALRM DT_GRAV DT_DIGITA`.split(' ');
const CHIKUNGUNYA_DATES = DENGUE_DATES;
const ZIKA_DATES = `DT_NOTIFIC DT_SIN_PRI DT_INVEST DT_OBITO DT_ENCERRA DT_DIGITA`.split(' ');

function descriptor(fields, dateFields) {
  const dates = new Set(dateFields);
  return fields.map(name => ({
    name,
    type: dates.has(name) ? 'date32[day]' : name === 'NU_IDADE_N' ? 'int64' : 'string'
  }));
}

export const SINAN_SCHEMAS = Object.freeze({
  dengue: Object.freeze({
    '2025': Object.freeze(descriptor(DENGUE_FIELDS, DENGUE_DATES)),
    '2026': Object.freeze(descriptor(DENGUE_FIELDS, DENGUE_DATES))
  }),
  chikungunya: Object.freeze({
    '2025': Object.freeze(descriptor(CHIKUNGUNYA_FIELDS, CHIKUNGUNYA_DATES)),
    '2026': Object.freeze(descriptor(CHIKUNGUNYA_FIELDS, CHIKUNGUNYA_DATES))
  }),
  zika: Object.freeze({
    '2024': Object.freeze(descriptor(ZIKA_FIELDS, ZIKA_DATES)),
    '2025': Object.freeze(descriptor(ZIKA_FIELDS, ZIKA_DATES)),
    '2026': Object.freeze(descriptor(ZIKA_FIELDS, ZIKA_DATES))
  })
});

export const SINAN_READ_COLUMNS = Object.freeze([
  'TP_NOT', 'ID_AGRAVO', 'DT_NOTIFIC', 'NU_ANO', 'SEM_NOT', 'SG_UF', 'ID_MN_RESI',
  'CLASSI_FIN', 'CRITERIO', 'NDUPLIC_N'
]);

export function getSinanSchema(disease, version) {
  return SINAN_SCHEMAS[disease]?.[String(version)] ?? null;
}

export function validateSinanSchema(disease, version, actualFields) {
  const expected = getSinanSchema(disease, version);
  if (!expected) throw new Error('Versão de esquema SINAN não inspecionada.');
  if (!Array.isArray(actualFields)) throw new Error('Metadados Parquet inválidos.');

  const actual = new Map();
  for (const field of actualFields) {
    if (!field || typeof field.name !== 'string' || actual.has(field.name)) {
      throw new Error('Esquema Parquet inválido ou com colunas duplicadas.');
    }
    actual.set(field.name, field.type);
  }
  const expectedNames = new Set(expected.map(field => field.name));
  const unknown = [...actual.keys()].filter(name => !expectedNames.has(name));
  const missing = expected.filter(field => !actual.has(field.name)).map(field => field.name);
  if (unknown.length || missing.length || actual.size !== expected.length) {
    throw new Error('Esquema Parquet desconhecido ou incompatível.');
  }
  for (const field of expected) {
    if (actual.get(field.name) !== field.type) {
      throw new Error('Tipo de coluna Parquet incompatível.');
    }
  }
  return { disease, version: String(version), columnCount: expected.length };
}
