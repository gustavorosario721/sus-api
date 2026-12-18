import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  FIELDS, aggregateRows, clean, normalizeAgravo, normalizeUf,
  parseCsvRows, parseNotificationDate
} from './import-annual.mjs';

const makeRow = (overrides = {}) => ({
  TP_NOT: '2', ID_AGRAVO: 'A90', DT_NOTIFIC: '2024-01-15', NU_ANO: '2024',
  SG_UF: 'BA', ID_MN_RESI: '2927408', CLASSI_FIN: '10', CRITERIO: '1', N_DUPLIC: '', NDUPLIC_N: '',
  ...overrides
});

test('normaliza campos de identificação e UF', () => {
  assert.equal(clean(' 0029.0 '), '0029');
  assert.equal(normalizeAgravo('a-90'), 'A90');
  assert.equal(normalizeUf('BA'), '29');
  assert.equal(normalizeUf('29'), '29');
  assert.equal(normalizeUf('XX'), null);
});

test('interpreta datas válidas e rejeita datas impossíveis', () => {
  assert.equal(parseNotificationDate('15/01/2024').toISOString(), '2024-01-15T00:00:00.000Z');
  assert.equal(parseNotificationDate('2024-02-30'), null);
});

test('agrega casos por UF e suprime grupos com menos de cinco notificações', () => {
  const result = aggregateRows('dengue', 2024, [
    ...Array.from({ length: 5 }, () => makeRow()),
    makeRow({ SG_UF: 'SP', ID_MN_RESI: '', CLASSI_FIN: '5' })
  ], new Map());
  const ba = result.records.find(item => item.territory_level === 'state' && item.territory_code === '29');
  const sp = result.records.find(item => item.territory_level === 'state' && item.territory_code === '35');
  assert.ok(ba);
  assert.equal(ba.measures.notification_count, 5);
  assert.equal(ba.measures.confirmed_cases, 5);
  assert.equal(sp, undefined);
  assert.equal(result.report.rows_read, 6);
  assert.equal(result.report.valid_notifications, 6);
  assert.equal(result.report.suppressed_groups, 1);
});

test('CSV incremental preserva separadores e aspas dentro de campos', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'acolhesus-csv-test-'));
  const path = join(folder, 'fixture.csv');
  try {
    const headers = FIELDS.join(';');
    await writeFile(path, `${headers}\r\n"2";"A90";"15/01/2024";"2024";"BA";"2927408";"10";"1";""\r\n`, 'utf8');
    const rows = [];
    for await (const row of parseCsvRows(path)) rows.push(row);
    assert.equal(rows.length, 2);
    assert.equal(rows[0][0], 'TP_NOT');
    assert.equal(rows[1][1], 'A90');
    assert.equal(rows[1][5], '2927408');
  } finally { await rm(folder, { recursive: true, force: true }); }
});
