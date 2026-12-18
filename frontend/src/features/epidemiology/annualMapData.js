import { UF_CODE_BY_SIGLA } from '../../geo3d/territories.js';
import { municipalityCodeFromRow } from '../maps/territoryScope.js';

// Quantidade oficial de municípios por UF (IBGE), usada somente para validar
// se uma soma municipal representa a cobertura completa de uma unidade federativa.
const MUNICIPALITIES_PER_UF = {
  RO:52, AC:22, AM:62, RR:15, PA:144, AP:16, TO:139, MA:217, PI:224,
  CE:184, RN:167, PB:223, PE:185, AL:102, SE:75, BA:417, MG:853,
  ES:78, RJ:92, SP:645, PR:399, SC:295, RS:497, MS:79, MT:141,
  GO:246, DF:1
};

const numeric = value => value === null || value === undefined || value === '' || !Number.isFinite(Number(value))
  ? null : Number(value);

/** Cria os valores do mapa sem transformar ausência de registro em zero. */
export function buildAnnualMapData({ stateRows = [], municipalityRows = [] } = {}) {
  const states = new Map();
  const municipalities = new Map();
  for (const row of stateRows) {
    if (row?.territory_level !== 'state') continue;
    const rawCode = String(row.territory_code || '').trim().toUpperCase();
    const uf = String(row.state_uf || rawCode).toUpperCase();
    const digits = rawCode.replace(/\D/g, '');
    const code = /^\d{2}$/.test(digits) ? digits : UF_CODE_BY_SIGLA[uf];
    const value = numeric(row.probable_cases);
    if (code && value !== null) states.set(code, value);
  }

  const groups = new Map();
  for (const row of municipalityRows) {
    if (row?.territory_level !== 'municipality') continue;
    const uf = String(row.state_uf || '').toUpperCase();
    if (!UF_CODE_BY_SIGLA[uf]) continue;
    const municipalityCode = municipalityCodeFromRow(row);
    if (municipalityCode && numeric(row.probable_cases) !== null) municipalities.set(municipalityCode, numeric(row.probable_cases));
    if (!municipalityCode) continue;
    const group = groups.get(uf) || { codes: new Set(), total: 0, hasMissing: false };
    if (group.codes.has(municipalityCode)) continue;
    group.codes.add(municipalityCode);
    const value = numeric(row.probable_cases);
    if (value === null) group.hasMissing = true;
    else group.total += value;
    groups.set(uf, group);
  }

  // Só usa soma municipal como substituta se houver um registro para cada
  // município da UF. Isso impede que uma cobertura parcial pareça um total.
  for (const [uf, group] of groups) {
    const expected = MUNICIPALITIES_PER_UF[uf];
    const code = UF_CODE_BY_SIGLA[uf];
    if (!states.has(code) && expected && group.codes.size === expected && !group.hasMissing) {
      states.set(code, group.total);
    }
  }
  return { states, municipalities };
}

export { MUNICIPALITIES_PER_UF };
