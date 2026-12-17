import { mkdtemp, rm } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { adaptDengueZip } from './adapters/dengue.js';
import { adaptChikungunyaZip } from './adapters/chikungunya.js';
import { adaptZikaZip } from './adapters/zika.js';
import { createSupabaseSyncPlan } from './collectorContract.js';

export const DEFAULT_SINAN_RESOURCES = Object.freeze([
  { key: 'dengue_2025', version: '2025', url: 'https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Dengue/parquet/DENGBR25.parquet.zip', adapt: adaptDengueZip },
  { key: 'dengue_2026', version: '2026', url: 'https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Dengue/parquet/DENGBR26.parquet.zip', adapt: adaptDengueZip },
  { key: 'chikungunya_2025', version: '2025', url: 'https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Chikungunya/parquet/CHIKBR25.parquet.zip', adapt: adaptChikungunyaZip },
  { key: 'chikungunya_2026', version: '2026', url: 'https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Chikungunya/parquet/CHIKBR26.parquet.zip', adapt: adaptChikungunyaZip },
  { key: 'zika_2024', version: '2024', url: 'https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Zikavirus/parquet/ZIKABR24.parquet.zip', adapt: adaptZikaZip },
  { key: 'zika_2025', version: '2025', url: 'https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Zikavirus/parquet/ZIKABR25.parquet.zip', adapt: adaptZikaZip },
  { key: 'zika_2026', version: '2026', url: 'https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Zikavirus/parquet/ZIKABR26.parquet.zip', adapt: adaptZikaZip }
]);

export function simulateSupabaseSyncPlan(plan, ledger = new Map()) {
  if (!plan?.beginArgs?.p_idempotency_key || !Array.isArray(plan.batches)) {
    throw new TypeError('Plano de sincronização inválido para simulação.');
  }
  const idempotencyKey = plan.beginArgs.p_idempotency_key;
  const datasetKey = plan.beginArgs.p_dataset_key;
  const versionKey = `dataset-version:${datasetKey}`;
  const previous = ledger.get(idempotencyKey);
  if (previous?.status === 'published') {
    return {
      status: 'published',
      simulated: true,
      idempotentReplay: true,
      idempotencyKey,
      versionNumber: previous.versionNumber,
      batchCount: 0,
      publishedRecordCount: 0,
      previousPublication: true
    };
  }
  const versionNumber = (ledger.get(versionKey)?.versionNumber || 0) + 1;
  const publication = {
    status: 'published',
    simulated: true,
    idempotentReplay: false,
    idempotencyKey,
    versionNumber,
    batchCount: plan.batches.length,
    publishedRecordCount: plan.aggregateCount,
    previousPublication: false
  };
  ledger.set(idempotencyKey, publication);
  ledger.set(versionKey, { versionNumber, currentIdempotencyKey: idempotencyKey });
  return publication;
}

async function obtainArchive(resource, directory, fetchImpl, signal) {
  if (resource.zipPath) return resource.zipPath;
  if (!resource.url) throw new Error('Fonte sem URL oficial.');
  const response = await fetchImpl(resource.url, { signal });
  if (!response?.ok || !response.body) throw new Error('Download da fonte oficial falhou.');
  const path = join(directory, `${resource.key}.parquet.zip`);
  await pipeline(Readable.fromWeb(response.body), createWriteStream(path));
  return path;
}

export async function runSinanDryRun(options = {}) {
  const resources = options.resources || DEFAULT_SINAN_RESOURCES;
  const fetchImpl = options.fetchImpl || fetch;
  const ledger = options.ledger || new Map();
  if (!Array.isArray(resources)) throw new TypeError('resources deve ser uma lista.');
  const directory = await mkdtemp(join(tmpdir(), 'acolhesus-sinan-dry-run-'));
  const results = [];
  try {
    for (const resource of resources) {
      try {
        const zipPath = await obtainArchive(resource, directory, fetchImpl, options.signal);
        const adapted = await resource.adapt(zipPath, {
          schemaVersion: String(resource.version),
          crosswalk: options.crosswalk,
          crosswalkVersion: options.crosswalkVersion,
          allowMissingNotificationDate: resource.allowMissingNotificationDate === true
        });
        if (!adapted.records.length) {
          results.push({
            resource: resource.key,
            status: 'no_publishable_aggregates',
            sourceRecordCount: adapted.sourceRecordCount,
            acceptedRecordCount: adapted.acceptedRecordCount,
            rejectedRecordCount: adapted.rejectedRecordCount,
            rejectedByReason: adapted.rejectedByReason,
            rejectedClassificationValues: adapted.rejectedClassificationValues,
            rejectedCriterionValues: adapted.rejectedCriterionValues,
            classificationBreakdown: adapted.classificationBreakdown,
            criterionBreakdown: adapted.criterionBreakdown,
            missingFieldCounts: adapted.missingFieldCounts,
            unresolvedMunicipalityRecordCount: adapted.unresolvedMunicipalityRecordCount,
            unresolvedMunicipalityCodes: adapted.unresolvedMunicipalityCodes,
            stateFallbackRecordCount: adapted.stateFallbackRecordCount,
            publishedRecordCount: 0,
            batchCount: 0
          });
          continue;
        }
        const plan = createSupabaseSyncPlan(adapted);
        const simulation = simulateSupabaseSyncPlan(plan, ledger);
        results.push({
          resource: resource.key,
          status: simulation.status,
          simulated: true,
          idempotentReplay: simulation.idempotentReplay,
          simulatedVersionNumber: simulation.versionNumber,
          sourceRecordCount: adapted.sourceRecordCount,
          acceptedRecordCount: adapted.acceptedRecordCount,
          rejectedRecordCount: adapted.rejectedRecordCount,
          rejectedByReason: adapted.rejectedByReason,
          rejectedClassificationValues: adapted.rejectedClassificationValues,
          rejectedCriterionValues: adapted.rejectedCriterionValues,
          classificationBreakdown: adapted.classificationBreakdown,
          criterionBreakdown: adapted.criterionBreakdown,
          missingFieldCounts: adapted.missingFieldCounts,
          unresolvedMunicipalityRecordCount: adapted.unresolvedMunicipalityRecordCount,
          unresolvedMunicipalityCodes: adapted.unresolvedMunicipalityCodes,
          stateFallbackRecordCount: adapted.stateFallbackRecordCount,
          suppressedGroups: adapted.suppressedGroups,
          publishedRecordCount: simulation.publishedRecordCount,
          batchCount: simulation.batchCount,
          reconciliation: adapted.reconciliation
        });
      } catch {
        results.push({
          resource: resource.key,
          status: 'failed',
          simulated: true,
          errorCode: 'DRY_RUN_RESOURCE_FAILED',
          note: 'Falha registrada sem mensagem original, conteúdo de linha ou PII.'
        });
      }
    }
    return {
      mode: 'dry-run',
      supabaseWritesEnabled: false,
      realRpcInvocations: 0,
      results,
      totals: {
        resources: results.length,
        published: results.filter(item => item.status === 'published').length,
        failed: results.filter(item => item.status === 'failed').length,
        batches: results.reduce((sum, item) => sum + item.batchCount, 0),
        publishedRecords: results.reduce((sum, item) => sum + item.publishedRecordCount, 0)
      }
    };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
