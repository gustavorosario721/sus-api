import test from 'node:test';
import assert from 'node:assert/strict';
import { getEpidemiologicalWeek, resolveEpidemiologicalPeriod } from './epidemiologicalCalendar.js';

const cases = [
  ['2023-12-31', '2024', 1, '2024-W01'],
  ['2024-12-29', '2025', 1, '2025-W01'],
  ['2025-12-28', '2025', 53, '2025-W53'],
  ['2026-01-03', '2025', 53, '2025-W53'],
  ['2026-01-04', '2026', 1, '2026-W01'],
  ['2026-12-27', '2026', 52, '2026-W52'],
  ['2027-01-02', '2026', 52, '2026-W52'],
  ['2027-01-03', '2027', 1, '2027-W01']
];

test('calendário epidemiológico oficial: transições de ano e semanas 52/53', () => {
  for (const [date, year, week, period] of cases) {
    const result = getEpidemiologicalWeek(date);
    assert.equal(result.year, year, date);
    assert.equal(result.week, week, date);
    assert.equal(result.period, period, date);
  }
});

test('a semana 53 só é aceita nos anos cujo calendário oficial a contém', () => {
  assert.equal(resolveEpidemiologicalPeriod('2025-12-28', '2025', '202553').ok, true);
  assert.deepEqual(resolveEpidemiologicalPeriod('2024-12-29', '2024', '202453'), {
    ok: false, reason: 'epidemiological_week_out_of_range'
  });
  assert.deepEqual(resolveEpidemiologicalPeriod('2026-12-27', '2026', '202653'), {
    ok: false, reason: 'epidemiological_week_out_of_range'
  });
});

test('rejeita data inválida, ano epidemiológico divergente e semana incompatível com a data', () => {
  assert.deepEqual(resolveEpidemiologicalPeriod('2026-02-31', '2026', '202609'), {
    ok: false, reason: 'notification_date_invalid'
  });
  assert.deepEqual(resolveEpidemiologicalPeriod('2026-01-04', '2025', '202601'), {
    ok: false, reason: 'epidemiological_week_year_mismatch'
  });
  assert.deepEqual(resolveEpidemiologicalPeriod('2025-12-31', '2026', '202601'), {
    ok: false, reason: 'date_week_mismatch'
  });
});

test('aceita Date32[day] do Parquet e datas ISO com dia validado', () => {
  const dayCount = Math.floor(Date.UTC(2026, 0, 4) / (24 * 60 * 60 * 1000));
  assert.equal(getEpidemiologicalWeek(dayCount).period, '2026-W01');
  assert.equal(getEpidemiologicalWeek(Date.UTC(2026, 0, 4)).period, '2026-W01');
  assert.equal(getEpidemiologicalWeek(new Date('2026-01-04T18:30:00.000Z')).period, '2026-W01');
  assert.equal(getEpidemiologicalWeek('2026-02-31'), null);
});

test('ausência de DT_NOTIFIC só é permitida em fixtures explicitamente marcadas', () => {
  assert.deepEqual(resolveEpidemiologicalPeriod(null, '2026', '202601'), {
    ok: false, reason: 'notification_date_missing'
  });
  assert.deepEqual(resolveEpidemiologicalPeriod(null, '2026', '202601', { allowMissingDate: true }), {
    ok: true, year: '2026', period: '2026-W01', dateValidated: false
  });
});
