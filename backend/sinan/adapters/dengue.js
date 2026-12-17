import { adaptSinanRows, createSinanAccumulator } from '../core.js';
import { readParquetZip } from '../parquet.js';
export const DENGUE_CONFIG = Object.freeze({
  datasetKey: 'dengue', agravos: new Set(['A90']),
  classifications: new Set(['10', '11', '12']),
  excludedClassifications: new Set(['5']),
  criteria: new Set(['1', '2']),
  classificationScope: 'confirmed_final_classification',
  excludeDuplicates: true,
  sourceReference: 'https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Dengue/parquet/DENGBR25.parquet.zip'
});
export const adaptDengueRows = (rows, options = {}) => adaptSinanRows(rows, DENGUE_CONFIG, options);
export async function adaptDengueZip(zipPath, options = {}) {
  const accumulator = createSinanAccumulator(DENGUE_CONFIG, options);
  await readParquetZip(zipPath, {
    disease: 'dengue', schemaVersion: options.schemaVersion ?? '2025',
    onRows: rows => rows.forEach(row => accumulator.consume(row))
  });
  return accumulator.finish();
}
