#!/usr/bin/env node
/**
 * Importa agregados anuais SINAN (2019–2026) usando somente Node.js.
 * Dry-run por padrão. A publicação exige --publish e a conexão protegida do coletor Supabase.
 */
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInflateRaw } from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';

export const YEARS = Object.freeze(Array.from({ length: 8 }, (_, index) => 2019 + index));
export const UF = Object.freeze({
  '11':'RO','12':'AC','13':'AM','14':'RR','15':'PA','16':'AP','17':'TO','21':'MA','22':'PI','23':'CE','24':'RN','25':'PB','26':'PE','27':'AL','28':'SE','29':'BA','31':'MG','32':'ES','33':'RJ','35':'SP','41':'PR','42':'SC','43':'RS','50':'MS','51':'MT','52':'GO','53':'DF'
});
const UF_INV = Object.freeze(Object.fromEntries(Object.entries(UF).map(([code, uf]) => [uf, code])));
export const FIELDS = Object.freeze(['TP_NOT','ID_AGRAVO','DT_NOTIFIC','NU_ANO','SG_UF','ID_MN_RESI','CLASSI_FIN','CRITERIO','NDUPLIC_N']);
const FORMATS = new Set(['csv']);
const USER_AGENT = 'AcolheSUS-SINAN-Annual-Node/1.0';
const IBGE_REFERENCE = 'https://servicodados.ibge.gov.br/api/v1/localidades/municipios?orderBy=nome';
const IBGE_MIRROR = 'https://raw.githubusercontent.com/CaiqueDourado/municipios-e-estados-do-brasil/main/raw/enrichment/ibge_localidades_municipios.json';
const SOURCES = Object.freeze({
  dengue: { package: 'arboviroses-dengue', folder: 'Dengue', prefix: 'DENGBR', title: 'Sinan Online — Dengue', url: 'https://dadosabertos.saude.gov.br/dataset/arboviroses-dengue', agravos: new Set(['A90']), discarded: new Set(['5']), confirmed: new Set(['10','11','12']) },
  chikungunya: { package: 'arboviroses-febre-de-chikungunya', folder: 'Chikungunya', prefix: 'CHIKBR', title: 'Sinan Online — Febre de Chikungunya', url: 'https://dadosabertos.saude.gov.br/dataset/arboviroses-febre-de-chikungunya', agravos: new Set(['A920']), discarded: new Set(['5']), confirmed: new Set(['13']) },
  zika: { package: 'arboviroses-zika-virus', folder: 'Zikavirus', prefix: 'ZIKABR', title: 'Sinan Net — Zika Vírus', url: 'https://dadosabertos.saude.gov.br/dataset/arboviroses-zika-virus', agravos: new Set(['A928']), discarded: new Set(['2']), confirmed: new Set(['1']) }
});

export function clean(value) {
  if (value === null || value === undefined) return '';
  const text = String(value).replace(/^\uFEFF/, '').trim();
  return /^\d+\.0+$/.test(text) ? text.replace(/\.0+$/, '') : text;
}

export function normalizeAgravo(value) {
  return clean(value).toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function normalizeUf(value) {
  const normalized = clean(value).toUpperCase();
  if (UF[normalized]) return normalized;
  return UF_INV[normalized] || null;
}

export function parseNotificationDate(value) {
  const text = clean(value);
  if (!text) return null;
  const patterns = [
    [/^(\d{4})-(\d{2})-(\d{2})$/, (_, y, m, d) => [Number(y), Number(m), Number(d)]],
    [/^(\d{2})\/(\d{2})\/(\d{4})$/, (_, d, m, y) => [Number(y), Number(m), Number(d)]],
    [/^(\d{4})(\d{2})(\d{2})$/, (_, y, m, d) => [Number(y), Number(m), Number(d)]],
    [/^(\d{2})-(\d{2})-(\d{4})$/, (_, d, m, y) => [Number(y), Number(m), Number(d)]]
  ];
  for (const [pattern, toParts] of patterns) {
    const match = text.match(pattern);
    if (!match) continue;
    const [year, month, day] = toParts(...match);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day) return date;
  }
  if (/^\d{4}-\d{2}-\d{2}$|^\d{2}\/\d{2}\/\d{4}$|^\d{8}$|^\d{2}-\d{2}-\d{4}$/.test(text)) return null;
  const parsed = new Date(text);
  return Number.isNaN(parsed.valueOf()) ? null : parsed;
}

export function normalizeTimestamp(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? null : date.toISOString();
}

async function getJson(url) {
  const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }, signal: AbortSignal.timeout(90000) });
  if (!response.ok) throw new Error(`Fonte respondeu HTTP ${response.status}: ${url}`);
  return response.json();
}

function csvCandidate(disease, year) {
  const source = SOURCES[disease];
  const suffix = `${source.prefix}${String(year).slice(-2)}.csv.zip`;
  return { name: `${source.title} - ${year}`, url: `https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/${source.folder}/csv/${suffix}`, format: 'csv' };
}

async function probeCsvCandidate(candidate) {
  for (const method of ['HEAD', 'GET']) {
    const headers = { 'User-Agent': USER_AGENT, Accept: '*/*' };
    if (method === 'GET') headers.Range = 'bytes=0-0';
    try {
      const response = await fetch(candidate.url, { method, headers, signal: AbortSignal.timeout(18000) });
      if (response.status === 404 || response.status === 403) return null;
      if (![200, 206].includes(response.status)) {
        if (method === 'HEAD' && [405, 501].includes(response.status)) continue;
        return null;
      }
      await response.body?.cancel();
      return { ...candidate, last_modified: response.headers.get('last-modified') };
    } catch (error) {
      if (method === 'HEAD') continue;
      throw error;
    }
  }
  return null;
}

async function discoverFromS3() {
  const candidates = Object.keys(SOURCES).flatMap(disease => YEARS.map(year => ({ disease, year, candidate: csvCandidate(disease, year) })));
  const found = new Map();
  const failures = new Set();
  let next = 0;
  const workers = Array.from({ length: 12 }, async () => {
    while (next < candidates.length) {
      const entry = candidates[next++];
      try {
        const resource = await probeCsvCandidate(entry.candidate);
        if (resource) found.set(`${entry.disease}/${entry.year}`, [resource, 'csv']);
      } catch (error) { failures.add(error.name || 'NetworkError'); }
    }
  });
  await Promise.all(workers);
  const missing = [];
  const result = {};
  for (const disease of Object.keys(SOURCES)) {
    result[disease] = {};
    for (const year of YEARS) {
      const item = found.get(`${disease}/${year}`);
      if (item) result[disease][year] = item;
      else missing.push(`${disease}/${year}`);
    }
  }
  if (missing.length) {
    const network = failures.size ? `; falhas de rede: ${[...failures].sort().join(', ')}` : '';
    throw new Error(`Arquivos CSV oficiais não localizados no armazenamento S3: ${missing.join(', ')}${network}`);
  }
  return result;
}

async function discover() {
  try {
    const result = {};
    for (const [disease, source] of Object.entries(SOURCES)) {
      const url = `https://dadosabertos.saude.gov.br/api/3/action/package_show?id=${encodeURIComponent(source.package)}`;
      const payload = await getJson(url);
      if (!payload?.success) throw new Error(`Catálogo oficial indisponível: ${source.package}`);
      const resources = payload.result?.resources || [];
      const byYear = new Map();
      for (const item of resources) {
        const resourceUrl = String(item.url || '');
        if (!resourceUrl.startsWith('https://')) continue;
        const filename = new URL(resourceUrl).pathname.toLowerCase();
        const match = resourceUrl.match(new RegExp(`${source.prefix}(\\d{2})`, 'i'));
        const namedYear = String(item.name || '').match(/\b(20(?:19|20|21|22|23|24|25|26))\b/);
        const year = match ? 2000 + Number(match[1]) : namedYear ? Number(namedYear[1]) : null;
        const format = clean(item.format).toLowerCase();
        const isCsv = format === 'csv' || /\.csv(?:\.zip)?$/.test(filename) || /\/csv\//.test(filename);
        if (!YEARS.includes(year) || !isCsv) continue;
        const date = String(item.last_modified || item.metadata_modified || '');
        const choices = byYear.get(year) || [];
        choices.push({ rank: 0, date, resource: { ...item, url: resourceUrl }, format: 'csv' });
        byYear.set(year, choices);
      }
      result[disease] = {};
      for (const year of YEARS) {
        const choices = byYear.get(year) || [];
        if (!choices.length) throw new Error(`CSV oficial ausente no catálogo: ${disease}/${year}`);
        choices.sort((a, b) => b.date.localeCompare(a.date));
        result[disease][year] = [choices[0].resource, choices[0].format];
      }
    }
    return result;
  } catch {
    // O portal CKAN pode limitar robôs; os mesmos recursos oficiais são consultados diretamente no S3.
    return discoverFromS3();
  }
}

async function download(url, destination) {
  const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(240000) });
  if (!response.ok) throw new Error(`Falha ao baixar recurso oficial (HTTP ${response.status}): ${url}`);
  await pipeline(Readable.fromWeb(response.body), createWriteStream(destination));
}

async function locateCsvInZip(path) {
  const handle = await import('node:fs/promises').then(module => module.open(path, 'r'));
  try {
    const stat = await handle.stat();
    const tailSize = Math.min(stat.size, 65557);
    const tail = Buffer.alloc(tailSize);
    await handle.read(tail, 0, tailSize, stat.size - tailSize);
    let eocd = -1;
    for (let index = tail.length - 22; index >= 0; index -= 1) {
      if (tail.readUInt32LE(index) === 0x06054b50) { eocd = index; break; }
    }
    if (eocd < 0) throw new Error('Arquivo ZIP inválido: diretório central não localizado.');
    const totalEntries = tail.readUInt16LE(eocd + 10);
    const centralOffset = tail.readUInt32LE(eocd + 16);
    if (centralOffset === 0xffffffff || totalEntries === 0xffff) throw new Error('ZIP64 não é suportado pelo importador Node.');
    const header = Buffer.alloc(46);
    let offset = centralOffset;
    const entries = [];
    for (let index = 0; index < totalEntries; index += 1) {
      await handle.read(header, 0, header.length, offset);
      if (header.readUInt32LE(0) !== 0x02014b50) throw new Error('Diretório central ZIP inválido.');
      const method = header.readUInt16LE(10);
      const compressedSize = header.readUInt32LE(20);
      const fileNameLength = header.readUInt16LE(28);
      const extraLength = header.readUInt16LE(30);
      const commentLength = header.readUInt16LE(32);
      const localHeaderOffset = header.readUInt32LE(42);
      const name = Buffer.alloc(fileNameLength);
      await handle.read(name, 0, fileNameLength, offset + 46);
      const filename = name.toString('utf8');
      const format = extname(filename).slice(1).toLowerCase();
      if (!filename.endsWith('/') && FORMATS.has(format)) entries.push({ filename, format, method, compressedSize, localHeaderOffset });
      offset += 46 + fileNameLength + extraLength + commentLength;
    }
    if (entries.length !== 1) throw new Error('O ZIP deve conter exatamente um CSV reconhecido.');
    const entry = entries[0];
    if (![0, 8].includes(entry.method)) throw new Error(`Método de compressão ZIP não suportado: ${entry.method}`);
    const local = Buffer.alloc(30);
    await handle.read(local, 0, local.length, entry.localHeaderOffset);
    if (local.readUInt32LE(0) !== 0x04034b50) throw new Error('Cabeçalho de arquivo ZIP inválido.');
    const nameLength = local.readUInt16LE(26);
    const extraLength = local.readUInt16LE(28);
    const dataStart = entry.localHeaderOffset + 30 + nameLength + extraLength;
    return { ...entry, dataStart };
  } finally {
    await handle.close();
  }
}

async function extractCsv(archive, output) {
  const fsPromises = await import('node:fs/promises');
  const handle = await fsPromises.open(archive, 'r');
  const prefix = Buffer.alloc(4);
  try { await handle.read(prefix, 0, 4, 0); }
  finally { await handle.close(); }
  if (prefix.toString('hex') !== '504b0304') {
    if (extname(archive).toLowerCase() === '.csv') return archive;
    throw new Error('O recurso baixado não é um ZIP nem um CSV simples.');
  }
  const entry = await locateCsvInZip(archive);
  const input = createReadStream(archive, { start: entry.dataStart, end: entry.dataStart + entry.compressedSize - 1 });
  const outputStream = createWriteStream(output);
  if (entry.method === 0) await pipeline(input, outputStream);
  else await pipeline(input, createInflateRaw(), outputStream);
  return output;
}

function detectDelimiter(sample) {
  const lines = sample.split(/\r?\n/).filter(Boolean).slice(0, 8);
  const candidates = [',', ';', '\t', '|'];
  return candidates.map(delimiter => ({ delimiter, score: lines.reduce((sum, line) => sum + line.split(delimiter).length - 1, 0) }))
    .sort((a, b) => b.score - a.score)[0].delimiter;
}

/** Parser CSV incremental: aspas, delimitadores internos e aspas escapadas. */
export async function* parseCsvRows(path) {
  const sampleBuffer = Buffer.alloc(65536);
  const sampleHandle = await import('node:fs/promises').then(module => module.open(path, 'r'));
  let bytesRead;
  try { ({ bytesRead } = await sampleHandle.read(sampleBuffer, 0, sampleBuffer.length, 0)); }
  finally { await sampleHandle.close(); }
  const sample = sampleBuffer.subarray(0, bytesRead).toString('utf8').replace(/^\uFEFF/, '');
  const delimiter = detectDelimiter(sample);
  const encoding = sample.includes('\uFFFD') ? 'latin1' : 'utf8';
  let row = [];
  let field = '';
  let quoted = false;
  let buffer = '';
  let first = true;
  const input = createReadStream(path, { highWaterMark: 1024 * 1024 });
  for await (const chunk of input) {
    buffer += chunk.toString(encoding);
    let index = 0;
    while (index < buffer.length) {
      const char = buffer[index];
      if (quoted) {
        if (char === '"') {
          if (index + 1 >= buffer.length) break;
          if (buffer[index + 1] === '"') { field += '"'; index += 2; continue; }
          quoted = false; index += 1; continue;
        }
        field += char; index += 1; continue;
      }
      if (char === '"' && field.length === 0) { quoted = true; index += 1; continue; }
      if (char === delimiter) { row.push(field); field = ''; index += 1; continue; }
      if (char === '\n' || char === '\r') {
        if (char === '\r' && index + 1 >= buffer.length) break;
        if (char === '\r' && buffer[index + 1] === '\n') index += 1;
        row.push(field); field = ''; index += 1;
        if (first) { row = row.map(value => value.replace(/^\uFEFF/, '').trim()); first = false; }
        if (row.some(value => value !== '')) yield row;
        row = []; continue;
      }
      field += char; index += 1;
    }
    buffer = buffer.slice(index);
  }
  buffer += '';
  for (const char of buffer) {
    if (quoted) { if (char === '"') quoted = false; else field += char; }
    else if (char === delimiter) { row.push(field); field = ''; }
    else if (char !== '\r' && char !== '\n') field += char;
  }
  if (field.length || row.length) {
    row.push(field);
    if (first) row = row.map(value => value.replace(/^\uFEFF/, '').trim());
    if (row.some(value => value !== '')) yield row;
  }
}

export function createMunicipalityCrosswalk(items, endpoint = 'IBGE Localidades') {
  const candidates = new Map();
  const direct = new Map();
  for (const item of items || []) {
    const code = String(item.id ?? '');
    if (!/^\d{7}$/.test(code) || !UF[code.slice(0, 2)]) continue;
    const shortCode = code.slice(0, 6);
    const list = candidates.get(shortCode) || [];
    list.push([code, code.slice(0, 2)]);
    candidates.set(shortCode, list);
    direct.set(code, [code, code.slice(0, 2)]);
  }
  const mapping = new Map([...candidates.entries()].filter(([, values]) => values.length === 1).map(([key, values]) => [key, values[0]]));
  for (const [key, value] of direct) mapping.set(key, value);
  if (mapping.size < 5000 || direct.size < 5000) throw new Error('Cruzamento IBGE incompleto; importação interrompida.');
  return { mapping, stats: { ibge_municipalities: items.length, unique_crosswalk_codes: direct.size, source: 'IBGE Localidades', retrieval_endpoint: endpoint } };
}

async function municipalityReference() {
  try {
    const items = await getJson(IBGE_REFERENCE);
    if (!Array.isArray(items) || items.length < 5000) throw new Error('Referência municipal oficial incompleta.');
    return { items, endpoint: 'IBGE API de Localidades' };
  } catch (officialError) {
    try {
      const items = await getJson(IBGE_MIRROR);
      if (!Array.isArray(items) || items.length < 5000) throw new Error('Espelho de referência municipal incompleto.');
      return { items, endpoint: 'espelho público dos dados de Localidades do IBGE (GitHub)' };
    } catch (mirrorError) {
      throw new Error(`Não foi possível obter a referência municipal do IBGE (API: ${officialError.message}; espelho: ${mirrorError.message}).`);
    }
  }
}

async function crosswalk() {
  const reference = await municipalityReference();
  return { ...createMunicipalityCrosswalk(reference.items, reference.endpoint), municipalities: reference.items };
}

function emptyAggregate() { return { notification_count: 0, probable_cases: 0, confirmed_cases: 0, discarded_cases: 0 }; }

function createAggregator(disease, year, mapping) {
  const source = SOURCES[disease];
  if (!source) throw new Error(`Agravo não suportado: ${disease}`);
  const totals = new Map();
  const diagnostics = Object.create(null);
  let read = 0;
  let valid = 0;
  let stateOnly = 0;
  const increment = key => { diagnostics[key] = (diagnostics[key] || 0) + 1; };
  const add = (level, code, discarded, confirmed) => {
    if (!code) return;
    const key = `${level}:${code}`;
    const aggregate = totals.get(key) || emptyAggregate();
    aggregate.notification_count += 1;
    aggregate.probable_cases += Number(!discarded);
    aggregate.confirmed_cases += Number(confirmed);
    aggregate.discarded_cases += Number(discarded);
    totals.set(key, aggregate);
  };

  const addRow = rawRow => {
    read += 1;
    const row = Object.fromEntries(Object.entries(rawRow).map(([key, value]) => [String(key).replace(/^\uFEFF/, '').trim().toUpperCase(), clean(value)]));
    if (row.TP_NOT !== '2') { increment('not_individual'); return; }
    if (!source.agravos.has(normalizeAgravo(row.ID_AGRAVO))) { increment('wrong_disease_code'); return; }
    if (row.NU_ANO !== String(year)) { increment('outside_file_year'); return; }
    const date = parseNotificationDate(row.DT_NOTIFIC);
    if (!date) { increment('invalid_notification_date'); return; }
    if (date.getUTCFullYear() !== year) { increment('notification_year_mismatch'); return; }
    if (row.NDUPLIC_N === '2') { increment('duplicates'); return; }

    const classification = row.CLASSI_FIN;
    const criterion = row.CRITERIO;
    const discarded = source.discarded.has(classification);
    const confirmed = source.confirmed.has(classification) && ['1', '2'].includes(criterion);
    if (source.confirmed.has(classification) && !confirmed) increment('confirmed_classification_without_valid_criterion');
    if (!criterion) increment('criterion_missing');
    else if (criterion === '3') increment('criterion_under_investigation');
    else if (!['1', '2'].includes(criterion)) increment('criterion_unknown');

    let uf = normalizeUf(row.SG_UF);
    const rawMunicipality = clean(row.ID_MN_RESI);
    const mapped = /^\d{6,7}$/.test(rawMunicipality) ? mapping.get(rawMunicipality) : null;
    let municipality = null;
    if (mapped && (!uf || mapped[1] === uf)) {
      [municipality, uf] = mapped;
    } else if (mapped && uf && mapped[1] !== uf) {
      increment('municipality_uf_mismatch');
    } else if (rawMunicipality) {
      increment('municipality_unmapped');
    } else {
      increment('municipality_missing');
    }
    if (!uf) { increment('invalid_residence_uf'); return; }

    valid += 1;
    if (!municipality) stateOnly += 1;
    add('state', uf, discarded, confirmed);
    add('municipality', municipality, discarded, confirmed);
    if (!classification) increment('classification_missing_included_as_suspected');
    else if (!source.discarded.has(classification) && !source.confirmed.has(classification)) increment('other_or_inconclusive_included_as_suspected');
  };

  const finish = () => {
  const records = [];
  let suppressed = 0;
  for (const [key, counts] of totals) {
    if (counts.notification_count < 5) { suppressed += 1; continue; }
    const [level, code] = key.split(':');
    const state = level === 'state' ? code : code.slice(0, 2);
    records.push({
      reference_year: year,
      reference_period: 'annual',
      territory_level: level,
      territory_code: code,
      dimensions: {
        period_type: 'annual',
        period_basis: 'notification_year',
        territory_code_system: level === 'state' ? 'IBGE_UF_2_DIGIT' : 'IBGE_7_DIGIT',
        state_uf: UF[state]
      },
      measures: { cases: counts.probable_cases, ...counts }
    });
  }
  records.sort((a, b) => a.territory_level.localeCompare(b.territory_level) || a.territory_code.localeCompare(b.territory_code));
  return {
    records,
    report: {
      disease, year, format: 'csv', rows_read: read, valid_notifications: valid,
      state_only_notifications: stateOnly, municipality_mapped_notifications: valid - stateOnly,
      diagnostics, published_aggregate_rows: records.length, suppressed_groups: suppressed
    }
  };
  };
  return { addRow, finish };
}

export function aggregateRows(disease, year, rows, mapping) {
  const aggregator = createAggregator(disease, year, mapping);
  for (const row of rows) aggregator.addRow(row);
  return aggregator.finish();
}

async function* recordsFromCsv(path) {
  const iterator = parseCsvRows(path)[Symbol.asyncIterator]();
  const first = await iterator.next();
  if (first.done) throw new Error('CSV vazio.');
  const headers = first.value.map(value => clean(value).toUpperCase());
  const indexes = new Map(headers.map((name, index) => [name, index]));
  const missing = FIELDS.filter(field => !indexes.has(field));
  if (missing.length) throw new Error(`Colunas ausentes no CSV: ${missing.join(', ')}`);
  let next;
  while (!(next = await iterator.next()).done) {
    const values = next.value;
    const row = {};
    for (const field of FIELDS) row[field] = clean(values[indexes.get(field)] ?? '');
    yield row;
  }
}

async function processFile(disease, year, archive, url, updated, mapping, folder) {
  const name = `${disease}-${year}.csv`;
  const csvPath = await extractCsv(archive, join(folder, name));
  const aggregator = createAggregator(disease, year, mapping);
  for await (const row of recordsFromCsv(csvPath)) aggregator.addRow(row);
  const { records, report } = aggregator.finish();
  report.source_url = url;
  report.source_updated_at = normalizeTimestamp(updated);
  return { records, report };
}

function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function sqlLiteral(value) {
  const serialized = typeof value === 'string' ? value : JSON.stringify(value);
  let tag = 'acolhesus_payload';
  while (serialized.includes(`$${tag}$`)) tag += '_x';
  return `$${tag}$${serialized}$${tag}$`;
}

function toSupabaseMunicipalities(items) {
  const municipalities = [];
  for (const item of items) {
    const code = String(item.id ?? '');
    const micro = item.microrregiao || {};
    const meso = micro.mesorregiao || {};
    const state = meso.UF || {};
    const stateCode = String(state.id ?? '');
    const region = String(state.regiao?.sigla || '');
    if (/^\d{7}$/.test(code) && UF[stateCode] && ['N', 'NE', 'CO', 'SE', 'S'].includes(region)) {
      municipalities.push({
        ibge_code: code, municipality_name: item.nome,
        state_uf: UF[stateCode], state_ibge_code: stateCode, region,
        source_key: 'ibge_localidades', source_reference: IBGE_REFERENCE
      });
    }
  }
  if (municipalities.length < 5000 || municipalities.length > 6000) throw new Error('Resposta IBGE municipal incompleta para publicação.');
  return municipalities;
}

function makePublicationSql(diseases, recordsByDisease, reportsByDisease, catalog, municipalities) {
  const sources = diseases.map(disease => {
    const source = SOURCES[disease];
    return {
      source_key: `sinan_${disease}`, dataset_key: disease, publisher: 'Ministério da Saúde',
      dataset_title: source.title, dataset_url: source.url, documentation_url: source.url,
      case_definition: 'Casos prováveis: todas as notificações individuais não duplicadas, exceto classificações descartadas; confirmados somente quando CLASSI_FIN corresponde ao agravo e CRITERIO é 1 (laboratorial) ou 2 (clínico-epidemiológico).',
      is_active: true
    };
  });
  const statements = [
    'BEGIN;',
    `SELECT private.upsert_annual_reference_data(${sqlLiteral(sources)}::jsonb, ${sqlLiteral(municipalities)}::jsonb);`
  ];
  for (const disease of diseases) {
    const source = SOURCES[disease];
    const records = recordsByDisease[disease];
    const resources = Object.entries(catalog[disease]).sort(([a], [b]) => Number(a) - Number(b)).map(([year, [resource, format]]) => ({
      year: Number(year), url: resource.url, format,
      updated_at: normalizeTimestamp(resource.last_modified || resource.metadata_modified)
    }));
    const updated = resources.map(item => item.updated_at).filter(Boolean).sort().at(-1) || null;
    const metadata = {
      processor: 'scripts/sinan-annual/import-annual.mjs', reference_years: YEARS,
      aggregation: 'annual_notification_year_by_residence', resources,
      privacy_min_group_size: 5,
      es_coverage_note: 'A partir de 2020, ES utiliza e-SUS Vigilância em Saúde; SINAN pode não conter toda a cobertura estadual.',
      reports: reportsByDisease[disease]
    };
    const digest = createHash('sha256').update(disease + stableStringify(records)).digest('hex');
    const begin = `SELECT private.begin_sync(${sqlLiteral(disease)}, ${sqlLiteral(`sinan_${disease}`)}, ${sqlLiteral(digest)}, ${sqlLiteral(source.url)}, ${updated ? `${sqlLiteral(updated)}::timestamptz` : 'NULL'}, ${records.length}, ${sqlLiteral(metadata)}::jsonb)`;
    const batchSql = [];
    for (let offset = 0; offset < records.length; offset += 250) {
      const batch = records.slice(offset, offset + 250).map(record => ({
        reference_year: record.reference_year,
        reference_period: record.reference_period,
        territory_level: record.territory_level,
        territory_code: record.territory_code,
        dimensions: record.dimensions,
        measures: record.measures
      }));
      batchSql.push(`PERFORM private.append_sync_batch(v_sync, ${batchSql.length + 1}, ${sqlLiteral(batch)}::jsonb);`);
    }
    statements.push(`DO $acolhesus_publish_${disease}$
DECLARE
  v_run jsonb;
  v_sync uuid;
  v_validation jsonb;
  v_result jsonb;
BEGIN
  ${begin} INTO v_run;
  IF v_run->>'status' = 'published' THEN RETURN; END IF;
  v_sync := (v_run->>'sync_id')::uuid;
  IF v_run->>'status' = 'collecting' THEN
    ${batchSql.join('\n    ')}
  END IF;
  v_validation := private.validate_sync(v_sync);
  IF v_validation->>'status' <> 'validated' THEN RAISE EXCEPTION 'Validação do conjunto anual % falhou: %', ${sqlLiteral(disease)}, v_validation; END IF;
  v_result := private.publish_sync(v_sync);
  IF v_result->>'status' <> 'published' THEN RAISE EXCEPTION 'Publicação do conjunto anual % não confirmada: %', ${sqlLiteral(disease)}, v_result; END IF;
END;
$acolhesus_publish_${disease}$;`);
  }
  statements.push('COMMIT;');
  return `${statements.join('\n\n')}\n`;
}

async function runPsql(sqlText) {
  const dsn = process.env.ACOLHESUS_DATABASE_URL;
  if (!dsn) throw new Error('ACOLHESUS_DATABASE_URL não configurada. A publicação exige a conexão do coletor Supabase.');
  const folder = await mkdtemp(join(tmpdir(), 'acolhesus-sinan-sql-'));
  const sqlPath = join(folder, 'publish.sql');
  let certPath = null;
  try {
    await writeFile(sqlPath, sqlText, { encoding: 'utf8', mode: 0o600 });
    const parsed = new URL(dsn);
    const password = decodeURIComponent(parsed.password || '');
    parsed.password = '';
    const ca = process.env.ACOLHESUS_DB_CA_CERT;
    if (ca) {
      if (ca.includes('BEGIN CERTIFICATE')) {
        certPath = join(folder, 'supabase-ca.pem');
        await writeFile(certPath, ca, { encoding: 'utf8', mode: 0o600 });
      } else certPath = ca;
      parsed.searchParams.set('sslrootcert', certPath);
    }
    const command = process.env.PSQL_BIN || 'psql';
    const child = spawn(command, ['--no-psqlrc', '--set=ON_ERROR_STOP=1', '--file', sqlPath, parsed.toString()], {
      stdio: ['ignore', 'inherit', 'inherit'], windowsHide: true,
      env: password ? { ...process.env, PGPASSWORD: password } : process.env
    });
    const [code] = await once(child, 'close');
    if (code !== 0) throw new Error(`psql encerrou com código ${code}; publicação não confirmada.`);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

function parseArguments(argv) {
  const options = { files: [], publish: false, skipCrosswalk: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--publish') options.publish = true;
    else if (arg === '--skip-crosswalk') options.skipCrosswalk = true;
    else if (arg === '--only') options.only = argv[++index];
    else if (arg === '--year') options.year = Number(argv[++index]);
    else if (arg === '--file') options.files.push(argv[++index]);
    else if (arg === '--help' || arg === '-h') options.help = true;
    else throw new Error(`Argumento não reconhecido: ${arg}`);
  }
  return options;
}

function printHelp() {
  process.stdout.write(`AcolheSUS · Importador SINAN em Node.js\n\nUso:\n  npm run data:sinan                  Executa validação (dry-run).\n  npm run data:sinan:publish          Publica os agregados no Supabase.\n\nOpções:\n  --only dengue|chikungunya|zika     Processa um agravo (somente dry-run).\n  --year 2019..2026                 Processa um ano (somente dry-run).\n  --file agravo:ano=arquivo.zip     Usa arquivo local CSV ou ZIP com um CSV.\n  --skip-crosswalk                  Pula o cruzamento IBGE (somente diagnóstico).\n  --publish                         Publica explicitamente no Supabase (exige 24 fontes).\n`);
}

export async function runImport(argv = process.argv.slice(2)) {
  const options = parseArguments(argv);
  if (options.help) { printHelp(); return 0; }
  const diseases = options.only ? [options.only] : Object.keys(SOURCES);
  const years = options.year ? [options.year] : YEARS;
  if (diseases.some(disease => !SOURCES[disease])) throw new Error('Agravo inválido.');
  if (years.some(year => !YEARS.includes(year))) throw new Error('Ano fora do intervalo 2019–2026.');
  if (options.publish && (options.only || options.year || options.files.length || options.skipCrosswalk)) {
    throw new Error('--publish exige as 24 fontes oficiais e o cruzamento IBGE completo.');
  }
  if (options.publish && !process.env.ACOLHESUS_DATABASE_URL) throw new Error('Defina ACOLHESUS_DATABASE_URL com a credencial operacional do coletor Supabase.');

  const folder = await mkdtemp(join(tmpdir(), 'acolhesus-sinan-'));
  try {
    const crosswalkData = options.skipCrosswalk ? { mapping: new Map(), stats: { crosswalk_skipped: true }, municipalities: [] } : await crosswalk();
    const mapping = crosswalkData.mapping;
    const overrides = new Map();
    for (const item of options.files) {
      const separator = item.indexOf('=');
      const [key, path] = [item.slice(0, separator), item.slice(separator + 1)];
      const [disease, yearText] = key.split(':');
      const year = Number(yearText);
      if (separator < 0 || !SOURCES[disease] || !YEARS.includes(year)) throw new Error(`Arquivo manual inválido: ${item}`);
      overrides.set(`${disease}/${year}`, path);
    }
    const requiredSourceKeys = diseases.flatMap(disease => years.map(year => `${disease}/${year}`));
    const catalog = requiredSourceKeys.every(key => overrides.has(key)) ? {} : await discover();
    const recordsByDisease = {};
    const reportsByDisease = {};
    const result = { mode: options.publish ? 'publish' : 'dry-run', supabase_writes_enabled: false, period: '2019-2026', crosswalk: crosswalkData.stats, datasets: {} };

    for (const disease of diseases) {
      recordsByDisease[disease] = [];
      reportsByDisease[disease] = [];
      for (const year of years) {
        const override = overrides.get(`${disease}/${year}`);
        let resource;
        let format;
        let sourcePath;
        if (override) {
          resource = { url: `local:${basename(override)}` };
          format = 'csv';
          sourcePath = override;
        } else {
          [resource, format] = catalog[disease][year];
          sourcePath = join(folder, `${disease}-${year}.zip`);
          await download(resource.url, sourcePath);
        }
        if (format !== 'csv') throw new Error(`Formato ${format} ainda não é aceito pelo importador Node; nenhum dado foi publicado.`);
        const { records, report } = await processFile(disease, year, sourcePath, resource.url, resource.last_modified || resource.metadata_modified, mapping, folder);
        report.crosswalk = crosswalkData.stats;
        reportsByDisease[disease].push(report);
        recordsByDisease[disease].push(...records);
      }
      const stateRows = recordsByDisease[disease].filter(row => row.territory_level === 'state');
      result.datasets[disease] = {
        reports: reportsByDisease[disease],
        annual_uf_totals: years.map(year => {
          const state = stateRows.filter(row => row.reference_year === year);
          const yearRows = recordsByDisease[disease].filter(row => row.reference_year === year);
          const sum = field => state.reduce((total, row) => total + row.measures[field], 0);
          return {
            year, uf_rows: state.length,
            municipality_rows: yearRows.filter(row => row.territory_level === 'municipality').length,
            notifications: sum('notification_count'), probable_cases: sum('probable_cases'),
            confirmed_cases: sum('confirmed_cases'), discarded_cases: sum('discarded_cases')
          };
        }),
        aggregate_rows: recordsByDisease[disease].length
      };
    }

    if (options.publish) {
      const resourcesCatalog = catalog;
      const sql = makePublicationSql(diseases, recordsByDisease, reportsByDisease, resourcesCatalog, toSupabaseMunicipalities(crosswalkData.municipalities));
      await runPsql(sql);
      result.mode = 'publish';
      result.supabase_writes_enabled = true;
      result.publications = Object.fromEntries(diseases.map(disease => [disease, {
        dataset: disease, status: 'published', aggregate_rows: recordsByDisease[disease].length,
        source_years: reportsByDisease[disease].length
      }]));
    }
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return 0;
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runImport().then(code => { process.exitCode = code; }).catch(error => {
    process.stderr.write(`${JSON.stringify({ status: 'failed', supabase_writes_enabled: false, error: error.message }, null, 2)}\n`);
    process.exitCode = 1;
  });
}
