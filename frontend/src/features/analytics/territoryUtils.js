import { UF_TABLE } from '../../geo3d/territories.js';

function normalized(value) {
  return String(value ?? '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleUpperCase('pt-BR');
}

/** Normaliza identificadores municipais SINAN/IBGE sem inventar dígitos ausentes. */
export function normalizeMunicipalityCode(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  return digits.length === 6 || digits.length === 7 ? digits : null;
}

/** Resolve uma UF sem deduzir a sigla pelas primeiras letras do nome do estado. */
export function resolveUfSigla(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return null;

  const exact = normalized(raw);
  const direct = UF_TABLE.find(item => item.sigla === exact || item.code === exact);
  if (direct) return direct.sigla;

  const parenthetical = exact.match(/\(([A-Z]{2})\)/)?.[1];
  if (parenthetical) {
    const match = UF_TABLE.find(item => item.sigla === parenthetical);
    if (match) return match.sigla;
  }

  const nameOnly = exact.replace(/\s*\([A-Z]{2}\)\s*$/, '').trim();
  const byName = UF_TABLE.find(item => normalized(item.nome) === nameOnly);
  if (byName) return byName.sigla;

  const digits = raw.replace(/\D/g, '');
  if (digits.length === 2 || digits.length === 6 || digits.length === 7) {
    const code = digits.slice(0, 2);
    return UF_TABLE.find(item => item.code === code)?.sigla || null;
  }

  return null;
}
