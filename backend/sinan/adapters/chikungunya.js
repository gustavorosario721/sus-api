import { adaptSinanRows, createSinanAccumulator } from '../core.js';
import { readParquetZip } from '../parquet.js';
export const CHIKUNGUNYA_CONFIG = Object.freeze({
  datasetKey: 'chikungunya', agravos: new Set(['A920']),
  classifications: new Set(['13']),
  excludedClassifications: new Set(['5']),
  criteria: new Set(['1', '2']),
  classificationScope: 'confirmed_final_classification',
  excludeDuplicates: true,
  sourceReference: 'https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Chikungunya/parquet/CHIKBR25.parquet.zip'
});
export const adaptChikungunyaRows = (rows, options = {}) => adaptSinanRows(rows, CHIKUNGUNYA_CONFIG, options);
export async function adaptChikungunyaZip(zipPath, options = {}) {
  const version = String(options.schemaVersion ?? '2025');
  const sourceReference = options.sourceReference ?? `https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Chikungunya/parquet/CHIKBR${version.slice(-2)}.parquet.zip`;
  const accumulator = createSinanAccumulator(CHIKUNGUNYA_CONFIG, { ...options, sourceReference });
  await readParquetZip(zipPath, {
    disease: 'chikungunya', schemaVersion: version,
    onRows: rows => rows.forEach(row => accumulator.consume(row))
  });
  return accumulator.finish();
}
