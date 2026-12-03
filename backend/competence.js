// Interpreta campos de competência/período publicados pelas fontes do DEMAS.
// Só aceita formatos explícitos e valida ano, mês e dia; qualquer outra forma
// resulta em null, sem presumir período.
//
// Formatos reconhecidos:
//   AAAAMM        (ex.: 202601)
//   AAAA-MM       (ex.: 2026-01)
//   AAAAMMDD      (ex.: 20260105)
//   AAAA-MM-DD    (ex.: 2026-01-05)
//   DD/MM/AAAA    (ex.: 05/01/2026)
//   MM/AAAA       (ex.: 01/2026)

function validPeriod(yearText, monthText, dayText) {
  const year = Number(yearText);
  const month = Number(monthText);
  if (!Number.isInteger(year) || year < 1900 || year > 2100) return null;
  if (!Number.isInteger(month) || month < 1 || month > 12) return null;
  if (dayText !== undefined) {
    const day = Number(dayText);
    const probe = new Date(Date.UTC(year, month - 1, day));
    if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) return null;
  }
  return { year, month };
}

export function parseCompetence(value) {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  let match = text.match(/^(\d{4})(\d{2})$/);
  if (match) return validPeriod(match[1], match[2]);
  match = text.match(/^(\d{4})-(\d{2})$/);
  if (match) return validPeriod(match[1], match[2]);
  match = text.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (match) return validPeriod(match[1], match[2], match[3]);
  match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) return validPeriod(match[1], match[2], match[3]);
  match = text.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (match) return validPeriod(match[3], match[2], match[1]);
  match = text.match(/^(\d{2})\/(\d{4})$/);
  if (match) return validPeriod(match[2], match[1]);
  return null;
}
