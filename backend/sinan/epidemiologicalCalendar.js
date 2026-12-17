const DAY_MS = 24 * 60 * 60 * 1000;

function parseDate32(value) {
  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) return null;
    return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
  }
  if (typeof value === 'number' && Number.isSafeInteger(value)) {
    const date = new Date(Math.abs(value) < 100000 ? value * DAY_MS : value);
    if (!Number.isFinite(date.getTime())) return null;
    return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  }
  if (typeof value === 'bigint' && Number.isSafeInteger(Number(value))) {
    const numeric = Number(value);
    const date = new Date(Math.abs(numeric) < 100000 ? numeric * DAY_MS : numeric);
    if (!Number.isFinite(date.getTime())) return null;
    return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  }
  if (typeof value === 'string') {
    const match = /^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/.exec(value.trim());
    if (!match) return null;
    const [, year, month, day] = match;
    const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
    if (date.getUTCFullYear() !== Number(year)
      || date.getUTCMonth() !== Number(month) - 1
      || date.getUTCDate() !== Number(day)) return null;
    return date;
  }
  return null;
}

function sundayOfWeek(date) {
  const start = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  return start - date.getUTCDay() * DAY_MS;
}

function firstEpidemiologicalWeekStart(year) {
  // SINAN convention: Sunday–Saturday; week 1 contains the majority of January.
  const januaryFourth = new Date(Date.UTC(year, 0, 4));
  return sundayOfWeek(januaryFourth);
}

export function getEpidemiologicalWeek(dateValue) {
  const date = parseDate32(dateValue);
  if (!date) return null;

  const weekStart = sundayOfWeek(date);
  const civilYear = date.getUTCFullYear();
  let epidemiologicalYear = civilYear;
  if (weekStart < firstEpidemiologicalWeekStart(civilYear)) {
    epidemiologicalYear -= 1;
  } else if (weekStart >= firstEpidemiologicalWeekStart(civilYear + 1)) {
    epidemiologicalYear += 1;
  }

  const firstWeekStart = firstEpidemiologicalWeekStart(epidemiologicalYear);
  const nextYearStart = firstEpidemiologicalWeekStart(epidemiologicalYear + 1);
  if (weekStart < firstWeekStart || weekStart >= nextYearStart) return null;

  const week = Math.floor((weekStart - firstWeekStart) / (7 * DAY_MS)) + 1;
  const startDate = new Date(weekStart).toISOString().slice(0, 10);
  const endDate = new Date(weekStart + 6 * DAY_MS).toISOString().slice(0, 10);
  return {
    year: String(epidemiologicalYear),
    week,
    period: `${epidemiologicalYear}-W${String(week).padStart(2, '0')}`,
    startDate,
    endDate
  };
}

export function resolveEpidemiologicalPeriod(dateValue, yearValue, weekValue, options = {}) {
  const yearText = String(yearValue ?? '').trim();
  const weekText = String(weekValue ?? '').trim();
  if (!yearText) return { ok: false, reason: 'temporal_year_missing' };
  if (!/^\d{4}$/.test(yearText) || Number(yearText) < 1900 || Number(yearText) > 2100) {
    return { ok: false, reason: 'temporal_year_invalid' };
  }
  if (!weekText) return { ok: false, reason: 'epidemiological_week_missing' };
  const match = /^(\d{4})(\d{2})$/.exec(weekText);
  if (!match) return { ok: false, reason: 'epidemiological_week_invalid' };
  if (match[1] !== yearText) return { ok: false, reason: 'epidemiological_week_year_mismatch' };
  const weekNumber = Number(match[2]);
  const firstWeekStart = firstEpidemiologicalWeekStart(Number(yearText));
  const nextYearStart = firstEpidemiologicalWeekStart(Number(yearText) + 1);
  const weekCount = (nextYearStart - firstWeekStart) / (7 * DAY_MS);
  if (!Number.isInteger(weekNumber) || weekNumber < 1 || weekNumber > weekCount) {
    return { ok: false, reason: 'epidemiological_week_out_of_range' };
  }

  const hasDate = dateValue !== null && dateValue !== undefined && String(dateValue).trim() !== '';
  if (!hasDate && options.allowMissingDate !== true) return { ok: false, reason: 'notification_date_missing' };
  if (!hasDate && options.allowMissingDate === true) {
    return { ok: true, year: yearText, period: `${yearText}-W${String(weekNumber).padStart(2, '0')}`, dateValidated: false };
  }
  const resolvedDate = getEpidemiologicalWeek(dateValue);
  if (!resolvedDate) return { ok: false, reason: 'notification_date_invalid' };
  if (resolvedDate.year !== yearText || resolvedDate.week !== weekNumber) {
    return { ok: false, reason: 'date_week_mismatch' };
  }
  return { ok: true, year: yearText, period: resolvedDate.period, dateValidated: true };
}
