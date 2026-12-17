const datasets = [
  {
    datasetKey: 'dengue',
    packageId: '4d5e5d44-58a8-4d67-b8aa-4ef1e4b00a1c',
    datasetUrl: 'https://dadosabertos.saude.gov.br/dataset/arboviroses-dengue'
  },
  {
    datasetKey: 'chikungunya',
    packageId: '5699abe0-0510-4da8-b47d-209b3bb32b34',
    datasetUrl: 'https://dadosabertos.saude.gov.br/dataset/arboviroses-febre-de-chikungunya'
  },
  {
    datasetKey: 'zika',
    packageId: '4557ba96-7d52-4a56-bd6f-f99a5af09f77',
    datasetUrl: 'https://dadosabertos.saude.gov.br/dataset/arboviroses-zika-virus'
  }
];

const response = [];
for (const dataset of datasets) {
  try {
    const url = new URL('https://dadosabertos.saude.gov.br/api/3/action/package_show');
    url.searchParams.set('id', dataset.packageId);
    const result = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (!result.ok) throw new Error('catalog_http_error');
    const payload = await result.json();
    if (payload?.success !== true || !payload?.result) throw new Error('catalog_invalid_response');
    const parquetResources = (payload.result.resources || [])
      .filter(resource => String(resource.format || '').toUpperCase() === 'PARQUET')
      .map(resource => ({
        id: resource.id,
        name: resource.name,
        url: resource.url,
        format: resource.format,
        created: resource.created || null,
        last_modified: resource.last_modified || null,
        size: resource.size || null,
        state: resource.state || null
      }))
      .sort((a, b) => String(a.name).localeCompare(String(b.name)));
    response.push({
      datasetKey: dataset.datasetKey,
      packageId: dataset.packageId,
      datasetUrl: dataset.datasetUrl,
      catalogAvailable: true,
      catalogMetadataModified: payload.result.metadata_modified || null,
      parquetResourceCount: parquetResources.length,
      parquetResources
    });
  } catch {
    response.push({
      datasetKey: dataset.datasetKey,
      packageId: dataset.packageId,
      datasetUrl: dataset.datasetUrl,
      catalogAvailable: false,
      errorCode: 'CKAN_METADATA_UNAVAILABLE'
    });
  }
}
process.stdout.write(JSON.stringify(response, null, 2) + '\n');
