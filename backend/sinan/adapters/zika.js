import { adaptSinanRows, createSinanAccumulator } from '../core.js';
import { readParquetZip } from '../parquet.js';
export const ZIKA_CONFIG = Object.freeze({
  datasetKey: 'zika', agravos: new Set(['A928']),
  classifications: new Set(['1']),
  excludedClassifications: new Set(['2']),
  criteria: new Set(['1', '2']),
  classificationScope: 'confirmed_final_classification',
  excludeDuplicates: true,
  sourceReference: 'https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Zikavirus/parquet/ZIKABR24.parquet.zip'
});
export const adaptZikaRows = (rows, options = {}) => adaptSinanRows(rows, ZIKA_CONFIG, options);
export async function adaptZikaZip(zipPath, options = {}) {
  const version = String(options.schemaVersion ?? '2024');
  const sourceReference = options.sourceReference ?? `https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Zikavirus/parquet/ZIKABR${version.slice(-2)}.parquet.zip`;
  const accumulator = createSinanAccumulator(ZIKA_CONFIG, { ...options, sourceReference });
  await readParquetZip(zipPath, {
    disease: 'zika', schemaVersion: version,
    onRows: rows => rows.forEach(row => accumulator.consume(row))
  });
  return accumulator.finish();
}
