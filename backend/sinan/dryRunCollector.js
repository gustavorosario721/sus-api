import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { adaptDengueZip } from './adapters/dengue.js';
import { adaptChikungunyaZip } from './adapters/chikungunya.js';
import { adaptZikaZip } from './adapters/zika.js';
import { createSupabaseSyncPlan, executeSupabaseSyncPlan } from './collectorContract.js';
import { consolidateSinanSnapshots, hashArchiveBytes } from './consolidate.js';

export const DEFAULT_SINAN_RESOURCES = Object.freeze([
  { key: 'dengue_2025', datasetKey: 'dengue', version: '2025', updatedAt: '2026-11-28T02:32:00-03:00', url: 'https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Dengue/parquet/DENGBR25.parquet.zip', adapt: adaptDengueZip },
  { key: 'dengue_2026', datasetKey: 'dengue', version: '2026', updatedAt: '2026-11-28T02:32:00-03:00', url: 'https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Dengue/parquet/DENGBR26.parquet.zip', adapt: adaptDengueZip },
  { key: 'chikungunya_2025', datasetKey: 'chikungunya', version: '2025', updatedAt: '2026-11-28T02:10:00-03:00', url: 'https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Chikungunya/parquet/CHIKBR25.parquet.zip', adapt: adaptChikungunyaZip },
  { key: 'chikungunya_2026', datasetKey: 'chikungunya', version: '2026', updatedAt: '2026-11-28T02:10:00-03:00', url: 'https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Chikungunya/parquet/CHIKBR26.parquet.zip', adapt: adaptChikungunyaZip },
  { key: 'zika_2024', datasetKey: 'zika', version: '2024', updatedAt: '2026-10-01T13:41:00-03:00', url: 'https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Zikavirus/parquet/ZIKABR24.parquet.zip', adapt: adaptZikaZip },
  { key: 'zika_2025', datasetKey: 'zika', version: '2025', updatedAt: '2026-11-28T02:04:00-03:00', url: 'https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Zikavirus/parquet/ZIKABR25.parquet.zip', adapt: adaptZikaZip },
  { key: 'zika_2026', datasetKey: 'zika', version: '2026', updatedAt: '2026-11-28T02:04:00-03:00', url: 'https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Zikavirus/parquet/ZIKABR26.parquet.zip', adapt: adaptZikaZip }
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

function inferredDatasetKey(resource) {
  return resource.datasetKey || String(resource.key || '').split('_')[0];
}

function sumNumber(items, field) {
  return items.reduce((sum, item) => sum + Number(item[field] || 0), 0);
}

export async function runSinanDryRun(options = {}) {
  const resources = options.resources || DEFAULT_SINAN_RESOURCES;
  const fetchImpl = options.fetchImpl || fetch;
  const ledger = options.ledger || new Map();
  if (!Array.isArray(resources)) throw new TypeError('resources deve ser uma lista.');
  const directory = await mkdtemp(join(tmpdir(), 'acolhesus-sinan-dry-run-'));
  const archives = [];
  const groups = new Map();
  const dryRun = typeof options.executePlan !== 'function';

  try {
    for (const resource of resources) {
      const datasetKey = inferredDatasetKey(resource);
      if (!groups.has(datasetKey)) groups.set(datasetKey, { snapshots: [], failed: [] });
      const group = groups.get(datasetKey);
      try {
        const zipPath = await obtainArchive(resource, directory, fetchImpl, options.signal);
        const bytes = await readFile(zipPath);
        const archiveStats = await stat(zipPath);
        const adapted = await resource.adapt(zipPath, {
          schemaVersion: String(resource.version),
          crosswalk: options.crosswalk,
          crosswalkVersion: options.crosswalkVersion,
          allowMissingNotificationDate: resource.allowMissingNotificationDate === true
        });
        const archive = {
          ...resource,
          datasetKey: adapted.datasetKey,
          url: resource.url || `https://fixture.invalid/${resource.key}`,
          sha256: hashArchiveBytes(bytes),
          sizeBytes: archiveStats.size
        };
        group.snapshots.push({ resource: archive, result: adapted });
        archives.push({
          resource: resource.key,
          datasetKey: adapted.datasetKey,
          status: 'validated',
          archiveSha256: archive.sha256,
          archiveSizeBytes: archive.sizeBytes,
          sourceRecordCount: adapted.sourceRecordCount,
          acceptedRecordCount: adapted.acceptedRecordCount,
          rejectedRecordCount: adapted.rejectedRecordCount,
          rejectedByReason: adapted.rejectedByReason,
          rejectedClassificationValues: adapted.rejectedClassificationValues,
          rejectedCriterionValues: adapted.rejectedCriterionValues,
          classificationBreakdown: adapted.classificationBreakdown,
          criterionBreakdown: adapted.criterionBreakdown,
          missingFieldCounts: adapted.missingFieldCounts,
          municipalityResolution: adapted.municipalityResolution,
          unresolvedMunicipalityRecordCount: adapted.unresolvedMunicipalityRecordCount,
          stateFallbackRecordCount: adapted.stateFallbackRecordCount,
          referenceYears: adapted.referenceYears,
          publishedGroupCount: adapted.records.length,
          suppressedGroups: adapted.suppressedGroups,
          suppressedGroupsByYear: adapted.suppressedGroupsByYear,
          suppressedCasesByTerritoryLevelByYear: adapted.suppressedCasesByTerritoryLevelByYear,
          aggregateCountsByTerritoryLevel: adapted.aggregateCountsByTerritoryLevel,
          aggregateCasesByTerritoryLevel: adapted.aggregateCasesByTerritoryLevel
        });
      } catch {
        group.failed.push(resource.key);
        archives.push({
          resource: resource.key,
          datasetKey,
          status: 'failed',
          errorCode: 'DRY_RUN_RESOURCE_FAILED',
          note: 'Falha registrada sem mensagem original, conteúdo de linha ou PII.'
        });
      }
    }

    const results = [];
    for (const [datasetKey, group] of groups) {
      if (group.failed.length) {
        results.push({
          datasetKey,
          status: 'failed',
          simulated: dryRun,
          errorCode: 'DISEASE_SNAPSHOT_INCOMPLETE',
          failedResources: group.failed,
          note: 'A doença não foi consolidada nem simulada porque ao menos um arquivo esperado falhou.'
        });
        continue;
      }

      let syncStarted = false;
      try {
        const consolidated = consolidateSinanSnapshots(datasetKey, group.snapshots);
        if (!consolidated.records.length) {
          results.push({
            datasetKey,
            status: 'no_publishable_aggregates',
            sourceRecordCount: consolidated.sourceRecordCount,
            acceptedRecordCount: consolidated.acceptedRecordCount,
            rejectedRecordCount: consolidated.rejectedRecordCount,
            referenceYears: consolidated.referenceYears,
            publishedAggregatesByYear: consolidated.publishedAggregatesByYear,
            reconciliation: consolidated.reconciliation,
            publishedRecordCount: 0,
            batchCount: 0,
            privacy: consolidated.privacy
          });
          continue;
        }
        const plan = createSupabaseSyncPlan(consolidated, {
          sourceKey: 'sinan',
          sourceReference: consolidated.records[0].source_reference,
          sourceUpdatedAt: null
        });
        syncStarted = !dryRun;
        const simulation = dryRun
          ? simulateSupabaseSyncPlan(plan, ledger)
          : await options.executePlan(plan);
        const idempotentReplay = simulation.idempotentReplay === true || simulation.skipped === true;
        const publishedRecordCount = dryRun
          ? simulation.publishedRecordCount
          : idempotentReplay ? 0 : Number(simulation.published_record_count ?? plan.aggregateCount);
        const batchCount = dryRun
          ? simulation.batchCount
          : idempotentReplay ? 0 : plan.batches.length;
        const versionNumber = simulation.versionNumber ?? simulation.version_number ?? null;
        results.push({
          datasetKey,
          status: simulation.status,
          simulated: dryRun,
          idempotentReplay,
          ...(dryRun ? { simulatedVersionNumber: versionNumber } : { versionNumber }),
          sourceRecordCount: consolidated.sourceRecordCount,
          acceptedRecordCount: consolidated.acceptedRecordCount,
          rejectedRecordCount: consolidated.rejectedRecordCount,
          referenceYears: consolidated.referenceYears,
          publishedAggregatesByYear: consolidated.publishedAggregatesByYear,
          archiveManifest: consolidated.archiveManifest,
          suppressedGroups: consolidated.suppressedGroups,
          suppressedGroupsByYear: consolidated.suppressedGroupsByYear,
          publishedRecordCount,
          batchCount,
          privacy: consolidated.privacy,
          reconciliation: consolidated.reconciliation
        });
      } catch (error) {
        results.push({
          datasetKey,
          status: 'failed',
          simulated: dryRun,
          errorCode: syncStarted
            ? (error?.permanent === true ? 'SYNC_PERMANENT_FAILURE' : 'SYNC_RETRYABLE_FAILURE')
            : 'DISEASE_CONSOLIDATION_FAILED',
          ...(syncStarted ? { phase: error?.phase || 'unknown', retryable: error?.permanent !== true } : {}),
          note: syncStarted
            ? 'A tentativa foi encerrada sem publicar dados incompletos; falhas recuperáveis preservam checkpoints.'
            : 'A doença não foi consolidada; proveniência e conteúdo permaneceram sem alteração.'
        });
      }
    }

    return {
      mode: dryRun ? 'dry-run' : 'sync',
      supabaseWritesEnabled: !dryRun,
      realRpcInvocations: options.getRpcInvocationCount?.() ?? 0,
      archives,
      results,
      totals: {
        resources: resources.length,
        validatedArchives: archives.filter(item => item.status === 'validated').length,
        failedArchives: archives.filter(item => item.status === 'failed').length,
        diseases: results.length,
        published: results.filter(item => item.status === 'published').length,
        failed: results.filter(item => item.status === 'failed').length,
        batches: results.reduce((sum, item) => sum + Number(item.batchCount || 0), 0),
        publishedRecords: results.reduce((sum, item) => sum + Number(item.publishedRecordCount || 0), 0)
      }
    };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function runSinanCollector(options = {}) {
  if (typeof options.rpc !== 'function') {
    throw new TypeError('Transporte PostgreSQL/RPC operacional é obrigatório para sincronização real.');
  }
  let realRpcInvocations = 0;
  return runSinanDryRun({
    ...options,
    executePlan: plan => executeSupabaseSyncPlan(plan, async (name, args) => {
      realRpcInvocations += 1;
      return options.rpc(name, args);
    }),
    getRpcInvocationCount: () => realRpcInvocations
  });
}
