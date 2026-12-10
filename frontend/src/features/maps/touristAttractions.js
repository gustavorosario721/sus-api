import { UF_TABLE } from '../../geo3d/territories.js';

// Subconjunto curado com um ponto por UF; nomes e coordenadas vinculados a
// objetos públicos do OpenStreetMap. Dados OSM: © colaboradores, licença ODbL.
const records = [
  ['RO', 'Museu da Estrada de Ferro Madeira-Mamoré', 'Porto Velho', 'Museu', -8.7657557, -63.9096326, 'node', 2795169460],
  ['AC', 'Parque Ambiental Chico Mendes', 'Rio Branco', 'Natureza', -10.0361155, -67.7936536, 'way', 135211678],
  ['AM', 'Teatro Amazonas', 'Manaus', 'Cultura', -3.1302835, -60.0234054, 'way', 794449274],
  ['RR', 'Orla Taumanan', 'Boa Vista', 'Natureza', 2.8140624, -60.6681235, 'way', 380105330],
  ['PA', 'Theatro da Paz', 'Belém', 'Cultura', -1.4530286, -48.4936826, 'way', 40527189],
  ['AP', 'Fortaleza de São José de Macapá', 'Macapá', 'História', 0.0310513, -51.0487588, 'relation', 1336144],
  ['TO', 'Praça dos Girassóis', 'Palmas', 'Cultura', -10.184565, -48.3336629, 'relation', 3499188],
  ['MA', 'Palácio dos Leões', 'São Luís', 'História', -2.5269686, -44.3065129, 'way', 409328630],
  ['PI', 'Museu do Homem Americano', 'São Raimundo Nonato', 'Museu', -9.0325549, -42.7008425, 'way', 556077869],
  ['CE', 'Centro Dragão do Mar de Arte e Cultura', 'Fortaleza', 'Cultura', -3.7216677, -38.5201742, 'relation', 5626526],
  ['RN', 'Praia de Ponta Negra', 'Natal', 'Praia', -5.8736046, -35.1766302, 'relation', 397020],
  ['PB', 'Centro Cultural São Francisco', 'João Pessoa', 'História', -7.1145883, -34.8825453, 'node', 2902104298],
  ['PE', 'Marco Zero', 'Recife', 'História', -8.063374, -34.8709722, 'node', 6498839844],
  ['AL', 'Museu Palácio Floriano Peixoto', 'Maceió', 'Museu', -9.6602926, -35.7397665, 'node', 812528777],
  ['SE', 'Oceanário de Aracaju', 'Aracaju', 'Natureza', -10.9789425, -37.0409656, 'way', 93284690],
  ['BA', 'Elevador Lacerda', 'Salvador', 'Arquitetura', -12.9740882, -38.5133597, 'way', 59224731],
  ['MG', 'Praça da Liberdade', 'Belo Horizonte', 'História', -19.9318722, -43.938041, 'way', 559449115],
  ['ES', 'Convento de Nossa Senhora da Penha', 'Vila Velha', 'História', -20.3293225, -40.2870728, 'way', 298241604],
  ['RJ', 'Cristo Redentor', 'Rio de Janeiro', 'Arquitetura', -22.9519173, -43.2104585, 'node', 4919986733],
  ['SP', 'Museu de Arte de São Paulo', 'São Paulo', 'Museu', -23.5614984, -46.6559642, 'way', 1370081491],
  ['PR', 'Jardim Botânico de Curitiba', 'Curitiba', 'Natureza', -25.4417091, -49.2386647, 'way', 607776738],
  ['SC', 'Ponte Hercílio Luz', 'Florianópolis', 'Arquitetura', -27.5938202, -48.5654433, 'way', 376367899],
  ['RS', 'Usina do Gasômetro', 'Porto Alegre', 'Cultura', -30.0340842, -51.2410902, 'relation', 8440037],
  ['MS', 'Bioparque Pantanal', 'Campo Grande', 'Natureza', -20.4556936, -54.5755889, 'relation', 14933084],
  ['MT', 'Parque Nacional da Chapada dos Guimarães', 'Chapada dos Guimarães', 'Natureza', -15.3447599, -55.8222659, 'relation', 10329722],
  ['GO', 'Igreja Matriz Nossa Senhora do Rosário', 'Pirenópolis', 'História', -15.8526676, -48.9589316, 'way', 225035021],
  ['DF', 'Catedral Metropolitana Nossa Senhora Aparecida', 'Brasília', 'Arquitetura', -15.7983445, -47.8755465, 'way', 66379902]
];

export const TOURIST_ATTRACTIONS = Object.freeze(records.map(([uf, name, municipality, category, lat, lon, osmType, osmId]) => ({
  id: `${uf}-${osmType}-${osmId}`,
  uf,
  name,
  municipality,
  category,
  lat,
  lon,
  source: 'OpenStreetMap',
  sourceUrl: `https://www.openstreetmap.org/${osmType}/${osmId}`
})));

export const TOURISM_CATEGORIES = Object.freeze(['Natureza', 'História', 'Cultura', 'Museu', 'Praia', 'Arquitetura']);

export function validateTouristAttractions(items = TOURIST_ATTRACTIONS) {
  const validCodes = new Set(UF_TABLE.map(({ sigla }) => sigla));
  const seen = new Set();
  const errors = [];
  for (const item of items) {
    if (!validCodes.has(item.uf)) errors.push(`UF inválida: ${item.uf}`);
    if (seen.has(item.uf)) errors.push(`Mais de um ponto cadastrado para ${item.uf}`);
    seen.add(item.uf);
    if (!item.name || !item.municipality || !Number.isFinite(item.lat) || !Number.isFinite(item.lon)) {
      errors.push(`Registro incompleto: ${item.id || item.uf}`);
    }
    if (item.lat < -34 || item.lat > 6 || item.lon < -74 || item.lon > -34) {
      errors.push(`Coordenada fora da área de referência brasileira: ${item.id || item.uf}`);
    }
    if (!/^https:\/\/www\.openstreetmap\.org\/(node|way|relation)\/[1-9]\d*$/.test(item.sourceUrl || '')) {
      errors.push(`Referência OSM inválida: ${item.id || item.uf}`);
    }
  }
  for (const { sigla } of UF_TABLE) if (!seen.has(sigla)) errors.push(`Sem ponto turístico associado à UF ${sigla}`);
  return errors;
}
