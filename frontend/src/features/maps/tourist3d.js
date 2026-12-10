// Miniaturas 3D simbólicas para o fill-extrusion do MapLibre.
// Medidas em pixels de tela, convertidas para metros conforme o zoom.
// O Cristo Redentor recebe uma geometria própria, separada dos ícones por categoria.

const WHITE = '#f4f1e8';
export const CHRIST_REDEEMER_ID = 'RJ-node-4919986733';
export const LACERDA_ELEVATOR_ID = 'BA-way-59224731';

// Peça: [x, y, largura, profundidade, base, topo, cor?, lados?, nome?].
const box = (x, y, w, d, z0, z1, color, name = 'segmento') => [x, y, w, d, z0, z1, color, 4, name];
const round = (x, y, w, z0, z1, color, name = 'segmento') => [x, y, w, w, z0, z1, color, 10, name];

const MODELS = {
  Natureza: [round(0, 0, 4, 0, 9, '#8a5a36'), round(0, 0, 18, 9, 15), round(0, 0, 13, 15, 21), round(0, 0, 7, 21, 27)],
  Praia: [box(0, 0, 22, 22, 0, 2, '#ead59a'), round(0, 0, 2.5, 2, 18, WHITE), round(0, 0, 20, 18, 21), round(0, 0, 11, 21, 24, WHITE), round(0, 0, 4, 24, 26)],
  Museu: [box(0, 0, 24, 16, 0, 3, WHITE), ...[-9, -3, 3, 9].flatMap(x => [-5, 5].map(y => round(x, y, 3, 3, 15, WHITE))), box(0, 0, 24, 16, 15, 19), box(0, 0, 18, 11, 19, 22), box(0, 0, 10, 6, 22, 25)],
  História: [box(0, 0, 18, 18, 0, 9, WHITE), ...[-9, 9].flatMap(x => [-9, 9].flatMap(y => [round(x, y, 7, 0, 15, WHITE), round(x, y, 8, 15, 18)])), box(0, 0, 9, 9, 9, 18), box(0, 0, 5, 5, 18, 23)],
  Cultura: [box(0, 0, 24, 18, 0, 3, WHITE), box(0, 0, 20, 14, 3, 13), round(0, 0, 13, 13, 18, '#f2c14e'), round(0, 0, 9, 18, 22, '#f2c14e'), round(0, 0, 2, 22, 28, WHITE)],
  Arquitetura: [box(0, 0, 18, 18, 0, 3, WHITE), box(0, 0, 10, 10, 3, 26), box(0, 0, 13, 13, 26, 31, WHITE), box(0, 0, 8, 8, 31, 34), round(0, 0, 2, 34, 40)]
};

// Geometria em camadas para sugerir o pedestal de 8 m, a túnica, a cabeça
// e os braços abertos do monumento. É uma miniatura cartográfica estilizada,
// não uma réplica escultórica de precisão.
const CHRIST_REDEEMER_MODEL = [
  box(0, 0, 14, 13, 0, 2.5, '#aaa9a3', 'base-do-pedestal'),
  box(0, 0, 10.5, 9.5, 2.5, 8, '#c9c8c0', 'pedestal'),
  box(0, 0, 9, 7.5, 8, 17, '#e5e3da', 'tunica-inferior'),
  box(0, 0, 7.7, 6.5, 17, 25, '#eeece4', 'tunica-superior'),
  box(0, 0, 10, 6.2, 24, 29, '#d7d6cf', 'ombros'),
  box(-9.4, 0, 10.5, 2.8, 25, 28, '#deddd6', 'braco-esquerdo'),
  box(9.4, 0, 10.5, 2.8, 25, 28, '#deddd6', 'braco-direito'),
  box(-14.3, 0, 2.8, 3.2, 25.5, 28.2, '#e9e7df', 'mao-esquerda'),
  box(14.3, 0, 2.8, 3.2, 25.5, 28.2, '#e9e7df', 'mao-direita'),
  box(0, 0, 3.1, 3.5, 28, 31, '#d2d0c9', 'pescoco'),
  round(0, 0, 4.2, 30.5, 38, '#f0eee7', 'cabeca')
];

// Modelo cartográfico estilizado do Elevador Lacerda: duas torres em cotas
// diferentes, volumes art déco, mirantes e passarela superior de ligação.
// As proporções servem à leitura no mapa, não representam escala construtiva.
const LACERDA_ELEVATOR_MODEL = [
  box(0, 0, 25, 15, 0, 2.5, '#b8a88f', 'base-rochosa'),
  box(-7.2, 0, 7, 7, 2.5, 54, '#e5d8c1', 'torre-cidade-baixa'),
  box(7.2, 0, 7, 7, 27, 59, '#eee2cc', 'torre-cidade-alta'),
  box(-7.2, 0, 10, 10, 52, 56, '#cbb99b', 'mirante-torre-baixa'),
  box(7.2, 0, 10, 10, 57, 61, '#cbb99b', 'mirante-torre-alta'),
  box(0, 0, 20, 5, 56, 60, '#eee5d5', 'passarela-superior'),
  box(0, 0, 21, 2.4, 60, 62, '#b8a88f', 'viga-da-passarela'),
  box(-7.2, 0, 7.5, 7.5, 56, 66, '#e8ddc9', 'volume-art-deco-baixo'),
  box(7.2, 0, 7.5, 7.5, 61, 69, '#e8ddc9', 'volume-art-deco-alto'),
  box(-7.2, 0, 5.2, 5.2, 66, 72, '#f4ead8', 'coroamento-baixo'),
  box(7.2, 0, 5.2, 5.2, 69, 72, '#f4ead8', 'coroamento-alto'),
  ...[-9.1, -7.2, -5.3].map(x => box(x, -3.8, 0.55, 0.45, 13, 43, '#c3b395', 'friso-vertical-baixo')),
  ...[5.3, 7.2, 9.1].map(x => box(x, -3.8, 0.55, 0.45, 36, 51, '#c3b395', 'friso-vertical-alto')),
  box(-7.2, 0, 4, 4, 72, 75, '#b8a88f', 'antena-baixa'),
  box(7.2, 0, 4, 4, 72, 75, '#b8a88f', 'antena-alta')
];

function ring(lon, lat, [x, y, w, d, , , , sides], metersPerPixel) {
  const latMeters = 111320;
  const lonMeters = latMeters * Math.cos(lat * Math.PI / 180);
  // Caixas usam os cantos; peças redondas, um polígono inscrito.
  const radius = sides === 4 ? Math.SQRT1_2 : 0.5;
  const points = Array.from({ length: sides }, (_, i) => {
    const angle = (i + 0.5) * 2 * Math.PI / sides;
    return [
      lon + (x + Math.cos(angle) * w * radius) * metersPerPixel / lonMeters,
      lat + (y + Math.sin(angle) * d * radius) * metersPerPixel / latMeters
    ];
  });
  return [...points, points[0]];
}

export function touristModelCollection(points = [], { zoom = 4, colors = {}, groundOf = () => 0 } = {}) {
  const numericZoom = Number(zoom);
  const safeZoom = Number.isFinite(numericZoom) ? Math.min(20, Math.max(0, numericZoom)) : 4;
  const features = points.flatMap(point => {
    const lat = Number(point?.lat);
    const lon = Number(point?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) return [];

    const metersPerPixel = 78271.517 * Math.cos(lat * Math.PI / 180) / 2 ** safeZoom;
    const rawGround = Number(groundOf(point));
    const ground = Number.isFinite(rawGround) ? Math.max(0, rawGround) : 0;
    const isChristRedeemer = point.id === CHRIST_REDEEMER_ID;
    const isLacerdaElevator = point.id === LACERDA_ELEVATOR_ID;
    const modelParts = isChristRedeemer
      ? CHRIST_REDEEMER_MODEL
      : isLacerdaElevator
        ? LACERDA_ELEVATOR_MODEL
        : (MODELS[point.category] || MODELS.Arquitetura);

    return modelParts.map(part => ({
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [ring(lon, lat, part, metersPerPixel)] },
      properties: {
        id: point.id, name: point.name, municipality: point.municipality, uf: point.uf,
        category: point.category, source: point.source, sourceUrl: point.sourceUrl,
        lon, lat,
        modelId: isChristRedeemer
          ? 'cristo-redentor'
          : isLacerdaElevator
            ? 'elevador-lacerda'
            : `categoria-${point.category || 'arquitetura'}`,
        modelPart: part[8] || 'segmento',
        color: part[6] || colors[point.category] || '#7253af',
        base: ground + part[4] * metersPerPixel,
        height: ground + part[5] * metersPerPixel
      }
    }));
  });
  return { type: 'FeatureCollection', features };
}
