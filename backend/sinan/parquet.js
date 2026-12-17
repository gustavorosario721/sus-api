import { createWriteStream } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Readable, Transform } from 'node:stream';
import { createInflateRaw } from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { asyncBufferFromFile, parquetMetadataAsync, parquetRead, parquetSchema } from 'hyparquet';
import { compressors } from 'hyparquet-compressors';
import { SINAN_READ_COLUMNS, validateSinanSchema } from './schemas.js';

const MAX_ZIP_BYTES = 100 * 1024 * 1024;
const MAX_PARQUET_BYTES = 1024 * 1024 * 1024;

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  return value >>> 0;
});

function updateCrc(crc, buffer) {
  let value = crc;
  for (const byte of buffer) value = CRC_TABLE[(value ^ byte) & 0xff] ^ (value >>> 8);
  return value >>> 0;
}

function findEndOfCentralDirectory(buffer) {
  const minimum = Math.max(0, buffer.length - 65557);
  for (let offset = buffer.length - 22; offset >= minimum; offset -= 1) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) return offset;
  }
  throw new Error('Arquivo ZIP inválido.');
}

function locateParquetEntry(buffer) {
  const eocd = findEndOfCentralDirectory(buffer);
  const disk = buffer.readUInt16LE(eocd + 4);
  const centralDisk = buffer.readUInt16LE(eocd + 6);
  const diskEntries = buffer.readUInt16LE(eocd + 8);
  const totalEntries = buffer.readUInt16LE(eocd + 10);
  const centralSize = buffer.readUInt32LE(eocd + 12);
  const centralOffset = buffer.readUInt32LE(eocd + 16);

  if (disk !== 0 || centralDisk !== 0 || diskEntries !== totalEntries
    || totalEntries === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) {
    throw new Error('Formato ZIP multidisco ou ZIP64 não suportado.');
  }
  if (centralOffset + centralSize > eocd || totalEntries > 100) {
    throw new Error('Diretório central ZIP inválido.');
  }

  const entries = [];
  let cursor = centralOffset;
  for (let index = 0; index < totalEntries; index += 1) {
    if (buffer.readUInt32LE(cursor) !== 0x02014b50) throw new Error('Entrada ZIP inválida.');
    const flags = buffer.readUInt16LE(cursor + 8);
    const method = buffer.readUInt16LE(cursor + 10);
    const crc = buffer.readUInt32LE(cursor + 16);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    const name = buffer.toString('utf8', cursor + 46, cursor + 46 + nameLength);
    entries.push({ name, flags, method, crc, compressedSize, uncompressedSize, localOffset });
    cursor += 46 + nameLength + extraLength + commentLength;
  }

  const parquetEntries = entries.filter(entry => entry.name.toLowerCase().endsWith('.parquet'));
  if (parquetEntries.length !== 1) throw new Error('ZIP deve conter exatamente um arquivo Parquet.');
  const entry = parquetEntries[0];
  if (entry.flags & 1) throw new Error('Arquivo ZIP criptografado não é aceito.');
  if (![0, 8].includes(entry.method)) throw new Error('Método de compressão ZIP desconhecido.');
  if (entry.compressedSize === 0xffffffff || entry.uncompressedSize === 0xffffffff
    || entry.compressedSize > MAX_ZIP_BYTES || entry.uncompressedSize > MAX_PARQUET_BYTES) {
    throw new Error('Tamanho de entrada ZIP fora do limite permitido.');
  }
  if (buffer.readUInt32LE(entry.localOffset) !== 0x04034b50) throw new Error('Cabeçalho local ZIP inválido.');
  const localNameLength = buffer.readUInt16LE(entry.localOffset + 26);
  const localExtraLength = buffer.readUInt16LE(entry.localOffset + 28);
  const dataOffset = entry.localOffset + 30 + localNameLength + localExtraLength;
  const dataEnd = dataOffset + entry.compressedSize;
  if (dataOffset < 0 || dataEnd > buffer.length) throw new Error('Dados ZIP truncados.');
  return { ...entry, dataOffset, dataEnd };
}

async function extractParquet(zipPath, destination) {
  const zipBuffer = await readFile(zipPath);
  if (zipBuffer.length > MAX_ZIP_BYTES) throw new Error('Arquivo ZIP excede o limite permitido.');
  const entry = locateParquetEntry(zipBuffer);
  let crc = 0xffffffff;
  let written = 0;
  const verify = new Transform({
    transform(chunk, encoding, callback) {
      written += chunk.length;
      if (written > MAX_PARQUET_BYTES) return callback(new Error('Parquet excede o limite permitido.'));
      crc = updateCrc(crc, chunk);
      callback(null, chunk);
    }
  });
  const source = Readable.from([zipBuffer.subarray(entry.dataOffset, entry.dataEnd)]);
  const decoder = entry.method === 8 ? createInflateRaw() : new PassThrough();
  await pipeline(source, decoder, verify, createWriteStream(destination, { flags: 'wx' }));
  if (written !== entry.uncompressedSize || ((crc ^ 0xffffffff) >>> 0) !== entry.crc) {
    throw new Error('Integridade do conteúdo ZIP inválida.');
  }
}

function physicalType(element) {
  const logical = element.logicalType ?? element.logical_type ?? {};
  const converted = element.converted_type ?? element.convertedType;
  const physical = element.type;
  if (logical.DATE !== undefined || converted === 6 || converted === 'DATE') return 'date32[day]';
  if (logical.STRING !== undefined || converted === 0 || converted === 'UTF8') return 'string';
  if (physical === 2 || physical === 'INT64') return 'int64';
  if (physical === 6 || physical === 'BYTE_ARRAY') return 'string';
  if (physical === 1 || physical === 'INT32') return 'int32';
  return 'unknown';
}

function metadataFields(metadata) {
  const schema = parquetSchema(metadata);
  return (schema.children || []).map(field => ({
    name: field.element.name,
    type: physicalType(field.element)
  }));
}

function rowsFromChunks(pending, completedRanges, chunk, onRows) {
  const { columnName, columnData } = chunk;
  if (!SINAN_READ_COLUMNS.includes(columnName)) return;
  const rowStart = Number(chunk.rowStart);
  const rowEnd = Number(chunk.rowEnd);
  if (!Number.isInteger(rowStart) || !Number.isInteger(rowEnd) || rowEnd <= rowStart) {
    throw new Error('Faixa de linhas Parquet inválida.');
  }
  const key = `${rowStart}:${rowEnd}`;
  const group = pending.get(key) || new Map();
  if (group.has(columnName)) throw new Error('Bloco Parquet duplicado.');
  group.set(columnName, columnData);
  pending.set(key, group);

  if (group.size !== SINAN_READ_COLUMNS.length) return;
  const length = rowEnd - rowStart;
  for (const column of SINAN_READ_COLUMNS) {
    if (!group.get(column) || group.get(column).length !== length) {
      throw new Error('Bloco Parquet incompleto.');
    }
  }
  if (completedRanges.some(([start, end]) => rowStart < end && rowEnd > start)) {
    throw new Error('Faixas Parquet sobrepostas; possível duplicidade de linhas.');
  }
  const rows = new Array(length);
  for (let index = 0; index < length; index += 1) {
    const row = {};
    for (const column of SINAN_READ_COLUMNS) row[column] = group.get(column)[index];
    rows[index] = row;
  }
  pending.delete(key);
  completedRanges.push([rowStart, rowEnd]);
  onRows(rows);
}

export function createParquetChunkAssembler(onRows, expectedRowCount = null) {
  if (typeof onRows !== 'function') throw new TypeError('Callback de processamento é obrigatório.');
  const pending = new Map();
  const completedRanges = [];
  return {
    add(chunk) {
      rowsFromChunks(pending, completedRanges, chunk, onRows);
    },
    finish() {
      if (pending.size) throw new Error('Leitura Parquet terminou com blocos incompletos.');
      const ranges = [...completedRanges].sort((a, b) => a[0] - b[0]);
      let cursor = 0;
      for (const [start, end] of ranges) {
        if (start !== cursor) throw new Error('Leitura Parquet contém lacunas ou faixas duplicadas.');
        cursor = end;
      }
      if (expectedRowCount !== null && cursor !== expectedRowCount) {
        throw new Error('Quantidade de linhas lidas difere dos metadados Parquet.');
      }
      return cursor;
    }
  };
}

export async function readParquetZip(zipPath, { disease, schemaVersion, onRows }) {
  if (typeof onRows !== 'function') throw new TypeError('Callback de processamento é obrigatório.');
  const temporaryDirectory = await mkdtemp(join(tmpdir(), 'acolhesus-sinan-'));
  const parquetPath = join(temporaryDirectory, 'source.parquet');
  try {
    await extractParquet(zipPath, parquetPath);
    const file = await asyncBufferFromFile(parquetPath);
    const metadata = await parquetMetadataAsync(file);
    const schemaInfo = validateSinanSchema(disease, schemaVersion, metadataFields(metadata));
    const expectedRows = metadata.num_rows !== undefined && metadata.num_rows !== null
      && Number.isInteger(Number(metadata.num_rows)) ? Number(metadata.num_rows) : null;
    const assembler = createParquetChunkAssembler(onRows, expectedRows);
    await parquetRead({
      file,
      columns: SINAN_READ_COLUMNS,
      compressors,
      onChunk: chunk => assembler.add(chunk)
    });
    assembler.finish();
    return schemaInfo;
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}
