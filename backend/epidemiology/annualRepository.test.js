import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchAnnualEpidemiology } from './annualRepository.js';

function createSupabaseMock(response) {
  const calls = [];
  const builder = {
    select(...args) { calls.push(['select',...args]); return this; },
    in(...args) { calls.push(['in',...args]); return this; },
    eq(...args) { calls.push(['eq',...args]); return this; },
    order(...args) { calls.push(['order',...args]); return this; },
    range(...args) { calls.push(['range',...args]); return this; },
    then(resolve,reject) { return Promise.resolve(response).then(resolve,reject); }
  };
  return { calls, client:{ from(table) { calls.push(['from',table]); return builder; } } };
}

test('consulta várias doenças, anos e município em uma única query paginada', async () => {
  const mock = createSupabaseMock({
    data:[{
      disease:'dengue', reference_year:2024, territory_level:'municipality',
      territory_code:'2927408', ibge_municipality_code:'2927408',
      notification_count:'120', probable_cases:'95', confirmed_cases:'80',
      discarded_cases:'5', population:'241000', incidence_rate_per_100k:'39.42'
    }],
    count:1, error:null
  });
  const result = await fetchAnnualEpidemiology(mock.client, {
    doencas:['dengue','zika'], anos:[2023,2024], nivel:'municipality',
    codigo_municipio:'2927408', pagina:2, limite:100
  });
  assert.equal(result.data[0].notification_count,120);
  assert.equal(result.data[0].probable_cases,95);
  assert.equal(result.data[0].population,241000);
  assert.equal(result.pagination.total,1);
  assert.equal(result.pagination.hasPrevious,true);
  assert.equal(result.pagination.hasNext,false);
  assert.ok(mock.calls.some(c=>c[0]==='in'&&c[1]==='disease'&&c[2].length===2));
  assert.ok(mock.calls.some(c=>c[0]==='in'&&c[1]==='reference_year'&&c[2].length===2));
  assert.ok(mock.calls.some(c=>c[0]==='eq'&&c[1]==='territory_code'&&c[2]==='2927408'));
  assert.ok(mock.calls.some(c=>c[0]==='range'&&c[1]===100&&c[2]===199));
});

test('não converte falha do Supabase em lista vazia', async () => {
  const mock = createSupabaseMock({ data:null, count:null, error:{ message:'permission denied' } });
  await assert.rejects(
    () => fetchAnnualEpidemiology(mock.client,{ doencas:['dengue'],anos:[2025],nivel:'state',pagina:1,limite:200 }),
    error => error.status===503 && error.code==='ANNUAL_QUERY_FAILED'
  );
});
