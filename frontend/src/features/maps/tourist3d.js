// Modelos turísticos 3D cartográficos para MapLibre fill-extrusion.
// As geometrias são estilizadas e dimensionadas para legibilidade cartográfica;
// não são réplicas arquitetônicas em escala real nem substituem dados oficiais.

export const CHRIST_REDEEMER_ID = 'RJ-node-4919986733';
export const LACERDA_ELEVATOR_ID = 'BA-way-59224731';

const C = {
  stone: '#e7e3d8', stoneLight: '#f7f3e9', stoneMid: '#c8c1b2', stoneDark: '#8f887c',
  concrete: '#b8c5c9', glass: '#75c5d2', glassLight: '#b7edf1', glassDark: '#287d93',
  red: '#bb5148', redLight: '#e17c66', gold: '#d5aa55', goldLight: '#f0d18a',
  green: '#2d916d', greenLight: '#77bf8d', greenDark: '#185e4b',
  blue: '#258bb2', blueLight: '#80d4e4', water: '#4bacc1', sand: '#e8cf94',
  roof: '#9c5b48', roofLight: '#c17b5d', dark: '#3f5662', white: '#f7f8f4'
};

// Peças: prismas verticais com polígonos no plano XY e alturas em unidades de tela.
const box = (x, y, w, d, z0, z1, color, name = 'volume') => ({
  points: [[x - w / 2, y - d / 2], [x + w / 2, y - d / 2], [x + w / 2, y + d / 2], [x - w / 2, y + d / 2]],
  z0, z1, color, name
});
const round = (x, y, diameter, z0, z1, color, name = 'volume', sides = 14) => ({
  points: Array.from({ length: sides }, (_, index) => {
    const angle = (index / sides) * Math.PI * 2;
    return [x + Math.cos(angle) * diameter / 2, y + Math.sin(angle) * diameter / 2];
  }),
  z0, z1, color, name
});
const poly = (points, z0, z1, color, name = 'volume') => ({ points, z0, z1, color, name });
const beam = (x1, y1, x2, y2, width, z0, z1, color, name = 'viga') => {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length = Math.hypot(dx, dy) || 1;
  const px = (dy / length) * width / 2;
  const py = (-dx / length) * width / 2;
  return poly([
    [x1 + px, y1 + py], [x2 + px, y2 + py],
    [x2 - px, y2 - py], [x1 - px, y1 - py]
  ], z0, z1, color, name);
};
const column = (x, y, diameter, z0, z1, color = C.stoneLight, name = 'coluna') => round(x, y, diameter, z0, z1, color, name, 12);
const dome = (x, y, diameter, base, height, color = C.stoneLight, name = 'cupula') => [
  round(x, y, diameter, base, base + height * .25, color, `${name}-base`),
  round(x, y, diameter * .78, base + height * .25, base + height * .52, color, `${name}-corpo`),
  round(x, y, diameter * .53, base + height * .52, base + height * .78, color, `${name}-coroa`),
  round(x, y, diameter * .24, base + height * .78, base + height, C.gold, `${name}-topo`)
];
const tree = (x, y, height = 25, foliage = C.green, prefix = 'arvore') => [
  column(x, y, 2.1, 0, height * .46, '#8d6848', `${prefix}-tronco`),
  round(x, y, height * .42, height * .34, height * .68, foliage, `${prefix}-copa-inferior`),
  round(x, y, height * .32, height * .57, height * .84, C.greenLight, `${prefix}-copa-superior`),
  round(x, y, height * .18, height * .78, height, foliage, `${prefix}-copa-topo`)
];
const gable = (x, y, width, depth, base, height, color = C.roof, name = 'telhado') => poly([
  [x - width / 2, y + depth / 2], [x, y - depth / 2], [x + width / 2, y + depth / 2]
], base, base + height, color, name);
const cross = (x, y, z0, z1, color = C.gold, prefix = 'cruz') => [
  box(x, y, 1.5, 1.7, z0, z1, color, `${prefix}-haste`),
  box(x, y, 5.5, 1.7, z0 + (z1 - z0) * .55, z0 + (z1 - z0) * .72, color, `${prefix}-travessa`)
];

function neoclassicalMuseum() {
  return [
    box(0, 0, 27, 20, 0, 3, C.stoneDark, 'plataforma'),
    box(0, 0, 24, 16, 3, 13, C.stone, 'corpo-principal'),
    ...[-9, -5.4, -1.8, 1.8, 5.4, 9].map(x => column(x, -8, 1.35, 3, 13, C.stoneLight, 'coluna-frontal')),
    box(0, -8, 23, 1.4, 12.8, 15, C.stoneLight, 'arquitrave'),
    gable(0, -8, 24, 3, 14.6, 4.2, C.stoneLight, 'frontao'),
    ...[-7, 0, 7].map(x => box(x, 7.1, 3.2, 1, 4, 10, C.stoneMid, 'pilastra-posterior')),
    ...dome(0, 1, 8, 13, 7, C.stoneLight, 'cupula-central'),
    column(0, -9.6, 2, 15, 19, C.gold, 'pinaculo')
  ];
}

function churchModel({ towers = 2, color = C.stoneLight, roof = C.roof } = {}) {
  const parts = [
    box(0, 2, 25, 18, 0, 3, C.stoneDark, 'adro'),
    box(0, 2, 17, 14, 3, 17, color, 'nave'),
    box(0, -6, 20, 6, 3, 19, color, 'fachada'),
    gable(0, -6, 20, 6, 18, 5, roof, 'frontao-telhado'),
    box(0, 2, 18, 15, 16, 19, roof, 'telhado-nave'),
    ...[-6.5, 6.5].map(x => box(x, -8, 1.4, 1.2, 5, 17, C.stoneMid, 'pilastra-fachada')),
    ...[-4.5, 4.5].map(x => box(x, -9.4, 2.2, .8, 8, 14, C.gold, 'janela-fachada'))
  ];
  if (towers === 2) {
    for (const x of [-7.8, 7.8]) {
      parts.push(
        box(x, -6.2, 4.8, 5, 16, 27, color, 'torre-sineira'),
        box(x, -6.2, 5.5, 5.8, 26, 29, roof, 'cornija-torre'),
        round(x, -6.2, 3.7, 29, 34, color, 'coroamento-torre'),
        ...cross(x, -6.2, 33, 40, C.gold, 'cruz-torre')
      );
    }
  } else {
    parts.push(...dome(0, -6, 8, 19, 9, color, 'cupula-fachada'));
  }
  parts.push(...cross(0, -6, 22, 30, C.gold, 'cruz-central'));
  return parts;
}

function fortModel() {
  return [
    poly([[-13, -13], [13, -13], [13, 13], [-13, 13]], 0, 3, C.stoneDark, 'base-fortaleza'),
    poly([[-11, -11], [11, -11], [11, 11], [-11, 11]], 3, 12, C.stone, 'muralha-externa'),
    box(0, 0, 13, 13, 3, 8, C.sand, 'patio-interno'),
    ...[[-10, -10], [10, -10], [-10, 10], [10, 10]].flatMap(([x, y], index) => [
      round(x, y, 7, 3, 15, C.stoneLight, `bastiao-${index + 1}`, 8),
      round(x, y, 4, 15, 18, C.stoneMid, `bastiao-topo-${index + 1}`, 8)
    ]),
    box(0, -12, 7, 2, 3, 12, C.stoneLight, 'portal'),
    box(0, -13.2, 4, 1.4, 12, 15, C.gold, 'lintel')
  ];
}

function naturePark() {
  return [
    round(0, 0, 27, 0, 2.2, C.greenDark, 'base-parque'),
    box(0, 0, 18, 4, 2.2, 2.8, C.sand, 'trilha-central'),
    ...tree(-8, -5, 26, C.green, 'arvore-oeste'),
    ...tree(7, -7, 29, C.greenDark, 'arvore-norte'),
    ...tree(-6, 7, 24, '#4aa77b', 'arvore-sul'),
    ...tree(8, 7, 23, '#368f68', 'arvore-leste')
  ];
}

function florianoPalace() {
  return [
    box(0, 0, 30, 20, 0, 2.4, C.stoneDark, 'esplanada-palacio-floriano'),
    box(0, 0, 21, 14, 2.4, 12.5, '#e6d9c2', 'corpo-central-palacio-floriano'),
    box(-10.4, 1, 8.4, 12, 2.4, 9.5, '#d2c0a3', 'ala-oeste-palacio-floriano'),
    box(10.4, 1, 8.4, 12, 2.4, 9.5, '#d2c0a3', 'ala-leste-palacio-floriano'),
    box(0, -7.6, 14, 2, 2.4, 15, C.stoneLight, 'portico-palacio-floriano'),
    ...[-5.5, -2.75, 0, 2.75, 5.5].map(x => column(x, -8.8, 1.25, 2.4, 13.5, C.white, 'coluna-portico-floriano')),
    box(0, -8.8, 17, 1.5, 13.2, 15.2, C.stoneLight, 'entablamento-palacio-floriano'),
    gable(0, -8.8, 17, 3.2, 15.1, 3.6, C.stoneLight, 'frontao-palacio-floriano'),
    ...dome(0, 0, 7.5, 12.4, 7.4, C.stoneLight, 'cupula-palacio-floriano'),
    box(-10.4, 1, 9.2, 13, 9.5, 11, C.roof, 'cobertura-ala-oeste-floriano'),
    box(10.4, 1, 9.2, 13, 9.5, 11, C.roof, 'cobertura-ala-leste-floriano'),
    ...[-10.4, 10.4].map(x => column(x, -5.8, 1.1, 11, 16, C.gold, 'pinaculo-ala-floriano'))
  ];
}

const CHRIST_REDEEMER_MODEL = [
  round(0, 0, 19, 0, 2.6, C.stoneDark, 'base-pedestal', 12),
  box(0, 0, 12, 11, 2.6, 8.5, C.stoneMid, 'pedestal'),
  poly([[-4.6, -3.9], [4.6, -3.9], [5.7, 3.2], [3.8, 5.2], [-3.8, 5.2], [-5.7, 3.2]], 8.5, 18, C.stoneLight, 'tunica-inferior'),
  poly([[-4.2, -3.2], [4.2, -3.2], [4.8, 2.8], [3.3, 3.6], [-3.3, 3.6], [-4.8, 2.8]], 18, 26, C.white, 'tunica-superior'),
  box(0, -1, 10.5, 5, 24.5, 29, C.stone, 'ombros'),
  poly([[-5, -1.2], [-4.1, -2.1], [-9.8, -3.2], [-15.4, -3.5], [-15, -.8], [-9.4, .1]], 25, 28.4, C.stoneLight, 'braco-esquerdo'),
  poly([[5, -1.2], [4.1, -2.1], [9.8, -3.2], [15.4, -3.5], [15, -.8], [9.4, .1]], 25, 28.4, C.stoneLight, 'braco-direito'),
  poly([[-16.7, -3.8], [-14.3, -4], [-14, -.6], [-17, -.5]], 25.2, 28.7, C.white, 'mao-esquerda'),
  poly([[16.7, -3.8], [14.3, -4], [14, -.6], [17, -.5]], 25.2, 28.7, C.white, 'mao-direita'),
  box(-2.3, -2, 1.1, .9, 17, 24.5, C.stoneMid, 'dobra-tunica-esquerda'),
  box(2.3, -2, 1.1, .9, 17, 24.5, C.stoneMid, 'dobra-tunica-direita'),
  column(0, 0, 3.2, 28.4, 31.5, C.stoneMid, 'pescoco'),
  ...[0, 1, 2, 3, 4].map(index => round(0, 0, 4.4 - index * .66, 30.5 + index * 1.35, 31.85 + index * 1.35, index % 2 ? C.stoneLight : C.white, index === 4 ? 'cabeca-topo' : `cabeca-volume-${index}`, 12)),
  round(0, 0, 1.1, 37.2, 38.2, C.stoneMid, 'coroa-cabeca', 10)
];

const LACERDA_ELEVATOR_MODEL = [
  box(0, 0, 31, 19, 0, 2.2, '#8e8b83', 'base-rochosa'),
  box(-8, 0, 8.6, 9.2, 2.2, 58, '#d6c7ad', 'torre-cidade-baixa'),
  box(8, 0, 8.6, 9.2, 27, 65, '#e9dec9', 'torre-cidade-alta'),
  box(-8, 0, 10.2, 10.5, 54, 57, '#b9a989', 'mirante-torre-baixa'),
  box(8, 0, 10.2, 10.5, 61, 64, '#c6b596', 'mirante-torre-alta'),
  box(0, 0, 20.4, 5.4, 59, 63.2, '#f1e7d3', 'passarela-superior'),
  box(0, 0, 21.5, 1.8, 63.2, 65, '#b9a989', 'viga-passarela'),
  box(-8, -4.9, 10, 1.1, 7, 9, '#bcae92', 'friso-base-baixo'),
  box(8, -4.9, 10, 1.1, 32, 34, '#c9b99d', 'friso-base-alto'),
  ...[-2.8, 0, 2.8].flatMap((y, index) => [
    box(-8, y, 6.4, .6, 12 + index * 10, 17 + index * 10, '#a9c6c5', `janela-baixa-${index + 1}`),
    box(8, y, 6.4, .6, 37 + index * 10, 42 + index * 10, '#8bb7bb', `janela-alta-${index + 1}`)
  ]),
  ...[-11.7, -8, -4.3].map((x, index) => box(x, -5.1, .65, .45, 12, 52, '#b49e7b', `friso-vertical-baixo-${index + 1}`)),
  ...[4.3, 8, 11.7].map((x, index) => box(x, -5.1, .65, .45, 37, 62, '#b49e7b', `friso-vertical-alto-${index + 1}`)),
  box(-8, 0, 11.3, 11.3, 57.5, 61, '#ede0c8', 'coroamento-baixo'),
  box(8, 0, 11.3, 11.3, 64.5, 68, '#f3e9d8', 'coroamento-alto'),
  box(-8, 0, 7.4, 7.4, 61, 69, '#d1c2a6', 'volume-superior-baixo'),
  box(8, 0, 7.4, 7.4, 68, 76, '#e6dac4', 'volume-superior-alto'),
  ...[-10.5, -8, -5.5].map(x => column(x, -5.1, .8, 8, 54, '#b49e7b', 'coluneta-baixa')),
  ...[5.5, 8, 10.5].map(x => column(x, -5.1, .8, 34, 63, '#b49e7b', 'coluneta-alta')),
  box(-8, 0, 4.2, 4.2, 76, 79, C.gold, 'pinaculo-baixo'),
  box(8, 0, 4.2, 4.2, 76, 79, C.gold, 'pinaculo-alto')
];

const MODEL_BY_ID = {
  [CHRIST_REDEEMER_ID]: CHRIST_REDEEMER_MODEL,
  [LACERDA_ELEVATOR_ID]: LACERDA_ELEVATOR_MODEL,
  'RO-node-2795169460': [
    box(0, 0, 27, 18, 0, 2.5, C.stoneDark, 'plataforma-ferrovia'),
    box(0, 0, 22, 13, 2.5, 12, C.stone, 'estacao-principal'),
    gable(0, 0, 24, 15, 12, 5, C.roof, 'telhado-estacao'),
    ...[-8, -4, 0, 4, 8].map(x => column(x, -6.6, 1.2, 2.5, 10, C.stoneLight, 'coluna-plataforma')),
    ...[-8, 0, 8].map(x => box(x, 7.1, 1.1, 1.1, 3, 9, C.stoneMid, 'pilastra-fundo')),
    box(-3, 0, 7, 5, 2.5, 6, C.dark, 'locomotiva-corpo'),
    round(-7, 0, 4.5, 2.5, 5, C.dark, 'roda-locomotiva'),
    round(1, 0, 4.5, 2.5, 5, C.dark, 'roda-locomotiva')
  ],
  'AC-way-135211678': naturePark(),
  'AM-way-794449274': [
    box(0, 0, 26, 19, 0, 3, C.stoneDark, 'base-teatro'),
    box(0, 0, 21, 15, 3, 16, C.stone, 'teatro-corpo'),
    ...[-8, -4.8, -1.6, 1.6, 4.8, 8].map(x => column(x, -7.5, 1.3, 3, 15, C.stoneLight, 'colunata-frontal')),
    box(0, -7.6, 20, 1.6, 14.5, 17, C.gold, 'cornija'),
    ...dome(0, 0, 11, 15.5, 9, '#9e5a49', 'cupula-amazonas'),
    round(0, 0, 4, 24, 27, C.gold, 'lanternim'),
    ...[-9, 9].map(x => box(x, 3, 3.3, 10, 3, 11, C.stoneMid, 'ala-lateral'))
  ],
  'RR-way-380105330': [
    box(0, 0, 29, 17, 0, 1.8, C.stoneDark, 'orla-base'),
    box(0, 5, 27, 5, 1.8, 2.6, C.water, 'faixa-rio'),
    box(0, -3, 22, 3, 1.8, 3, C.sand, 'calcada-orla'),
    box(0, -7, 11, 4, 2, 7, C.stoneLight, 'pavilhao'),
    ...[-8, 0, 8].map(x => column(x, -7, 1.2, 2, 8, C.gold, 'pilar-pavilhao')),
    ...tree(-10, 2, 17, C.green, 'palmeira-1'),
    ...tree(10, 2, 17, C.greenDark, 'palmeira-2')
  ],
  'PA-way-40527189': neoclassicalMuseum(),
  'AP-relation-1336144': fortModel(),
  'TO-relation-3499188': [
    box(0, 0, 29, 23, 0, 2, C.stoneDark, 'praca-base'),
    box(0, 0, 18, 14, 2, 3, C.sand, 'esplanada'),
    ...Array.from({ length: 8 }, (_, i) => {
      const angle = (i / 8) * Math.PI * 2;
      return beam(Math.cos(angle) * 4, Math.sin(angle) * 4, Math.cos(angle) * 13, Math.sin(angle) * 13, 2.2, 2.5, 4.2, C.gold, `raio-sol-${i + 1}`);
    }),
    box(0, 0, 4.5, 4.5, 3, 38, C.stoneLight, 'obelisco'),
    box(0, 0, 6.8, 6.8, 36, 39, C.gold, 'capitel-obelisco'),
    column(0, 0, 2.2, 39, 44, C.stone, 'ponta-obelisco')
  ],
  'MA-way-409328630': [
    box(0, 0, 26, 19, 0, 3, C.stoneDark, 'terreno-palacio'),
    box(0, 0, 22, 15, 3, 14, '#e3d6bd', 'palacio-central'),
    box(-7, 0, 8, 14, 3, 11, '#c9b58f', 'ala-esquerda'),
    box(7, 0, 8, 14, 3, 11, '#c9b58f', 'ala-direita'),
    box(0, -7.7, 22, 1.2, 13, 15, C.gold, 'cornija-palacio'),
    ...[-8, -4, 0, 4, 8].map(x => column(x, -7.7, 1.2, 3, 13, C.stoneLight, 'coluna-palacio')),
    ...[-7, 0, 7].map(x => box(x, 7.3, 3, 1, 4, 9, C.stoneMid, 'janela-traseira')),
    column(0, 0, 1.5, 15, 25, C.gold, 'mastro-palacio')
  ],
  'PI-way-556077869': [
    box(0, 0, 27, 18, 0, 2.2, C.stoneDark, 'base-museu'),
    box(0, 0, 23, 14, 2.2, 9.5, C.stoneLight, 'museu-bloco'),
    box(0, 0, 25, 16, 9.5, 12, C.roof, 'marquise'),
    ...[-8, -4, 0, 4, 8].map(x => column(x, -6.7, 1.1, 2.2, 9.5, C.stoneMid, 'apoio-museu')),
    ...[-8, 0, 8].map(x => box(x, 5, 3, 1, 3, 7, C.glassDark, 'janela-museu')),
    column(0, -9, 1.2, 12, 18, C.gold, 'totem-museu')
  ],
  'CE-relation-5626526': [
    box(0, 0, 28, 20, 0, 2.5, C.dark, 'plaza-centro-cultural'),
    box(-6, 0, 12, 15, 2.5, 12, C.red, 'volume-vermelho'),
    box(6, 1, 12, 13, 2.5, 10, C.glassDark, 'volume-azul'),
    box(0, -8, 17, 3, 2.5, 8, C.stoneLight, 'passarela'),
    beam(-12, 7, 12, 7, 1.3, 12, 15, C.gold, 'marquise-metalica'),
    round(0, 0, 5.4, 12, 18, C.gold, 'escultura-dragao'),
    ...[-9, 0, 9].map(x => column(x, -8.5, .9, 2.5, 11, C.stoneLight, 'pilar-entrada'))
  ],
  'RN-relation-397020': [
    box(0, 0, 29, 17, 0, 1.8, C.sand, 'faixa-praia'),
    poly([[-13, 5], [-7, -3], [-2, -7], [4, -8], [9, -3], [13, 5]], 1.8, 14, '#d3b77b', 'morro-do-careca-base'),
    poly([[-9, 4], [-5, -2], [0, -6], [5, -4], [9, 4]], 14, 23, '#e4c991', 'morro-do-careca-topo'),
    ...tree(-11, -7, 18, C.green, 'coqueiro-1'),
    ...tree(12, -6, 17, C.greenDark, 'coqueiro-2'),
    box(0, 9, 20, 1.2, 1.8, 2.4, C.water, 'linha-mar')
  ],
  'PB-node-2902104298': churchModel({ towers: 2, color: '#dfd1ba', roof: '#6f5a4a' }),
  'PE-node-6498839844': [
    round(0, 0, 26, 0, 2.2, C.stoneDark, 'praca-marco-zero', 20),
    round(0, 0, 21, 2.2, 3, C.stoneLight, 'rosa-dos-ventos-base', 20),
    ...Array.from({ length: 8 }, (_, i) => {
      const angle = (i / 8) * Math.PI * 2;
      const radius = i % 2 ? 10 : 12;
      return poly([
        [Math.cos(angle) * 1.8, Math.sin(angle) * 1.8],
        [Math.cos(angle + .16) * radius, Math.sin(angle + .16) * radius],
        [Math.cos(angle - .16) * radius, Math.sin(angle - .16) * radius]
      ], 3, 4.2, i % 2 ? C.blue : C.gold, `rosa-vento-${i + 1}`);
    }),
    round(0, 0, 4.5, 3, 8, C.gold, 'centro-compasso'),
    column(0, 0, 1.8, 8, 18, C.stoneLight, 'marco-central')
  ],
  'AL-node-812528777': florianoPalace(),
  'SE-way-93284690': [
    round(0, 0, 27, 0, 2.5, C.blue, 'base-oceanario', 18),
    box(0, 0, 21, 15, 2.5, 8, C.glass, 'aquario-principal'),
    round(0, 0, 13, 8, 16, C.glassLight, 'domo-aquario', 18),
    round(-8, 3, 6, 2.5, 7, C.water, 'tanque-oeste'),
    round(8, 3, 6, 2.5, 7, C.water, 'tanque-leste'),
    box(0, -8.5, 22, 2, 2.5, 4, C.stoneLight, 'marquise-aquario'),
    column(0, 0, 2, 16, 20, C.gold, 'ponto-observacao')
  ],
  'MG-way-559449115': [
    box(0, 0, 28, 19, 0, 2, C.stoneDark, 'praca-liberdade-base'),
    round(0, 0, 9, 2, 5, C.water, 'fonte-central'),
    round(0, 0, 5, 5, 8, C.stoneLight, 'fonte-coluna'),
    column(0, 0, 2.5, 8, 32, C.gold, 'obelisco-praca'),
    ...[-10, 0, 10].flatMap(x => [-6, 6].map(y => box(x, y, 2.4, 2.4, 2, 7, C.stone, 'marco-jardim'))),
    ...tree(-10, -7, 18, C.green, 'arvore-praca-oeste'),
    ...tree(10, 7, 18, C.greenDark, 'arvore-praca-leste')
  ],
  'ES-way-298241604': [
    round(0, 0, 29, 0, 7, '#8d8e75', 'morro-penha-base', 12),
    box(0, 0, 19, 13, 7, 10, C.stoneDark, 'patio-convento'),
    box(0, -1, 16, 11, 10, 20, C.stoneLight, 'igreja-convento'),
    gable(0, -1, 18, 12, 20, 5, C.roof, 'telhado-convento'),
    ...[-6, 6].map(x => box(x, -6.8, 3.5, 3.5, 10, 25, C.stone, 'torre-convento')),
    ...[-6, 6].flatMap(x => cross(x, -6.8, 25, 31, C.gold, 'cruz-torre')),
    ...tree(-11, 9, 17, C.green, 'vegetacao-penha')
  ],
  'SP-way-1370081491': [
    box(0, 0, 31, 21, 0, 2.2, C.stoneDark, 'base-masp'),
    ...[-10.5, 10.5].flatMap(x => [-6.7, 6.7].map(y => box(x, y, 2.2, 2.2, 2.2, 26, C.red, 'pilar-suspensao'))),
    box(0, 0, 29, 18, 25, 31, C.red, 'volume-suspenso'),
    box(0, 0, 28, 16.8, 31, 33, C.redLight, 'cobertura-masp'),
    ...[-8, -4, 0, 4, 8].map(x => box(x, -9.3, 2.6, .5, 26, 30, C.glassLight, 'vidro-fachada')),
    box(0, 9.5, 25, .9, 26, 29, C.dark, 'fachada-traseira')
  ],
  'PR-way-607776738': [
    box(0, 0, 27, 20, 0, 2, C.greenDark, 'jardim-botanico-base'),
    box(0, 0, 20, 14, 2, 7, C.glassDark, 'estufa-base'),
    ...dome(0, 0, 18, 7, 15, C.glassLight, 'cobertura-estufa'),
    ...Array.from({ length: 8 }, (_, i) => {
      const angle = i * Math.PI / 4;
      return beam(Math.cos(angle) * 2, Math.sin(angle) * 2, Math.cos(angle) * 9, Math.sin(angle) * 9, .65, 7, 21, C.white, `arco-estufa-${i + 1}`);
    }),
    ...tree(-10, -7, 15, C.green, 'jardim-arvore-1'),
    ...tree(10, 7, 15, C.greenLight, 'jardim-arvore-2')
  ],
  'SC-way-376367899': [
    box(0, 0, 31, 7, 0, 2, C.stoneDark, 'canal-base'),
    beam(-14, 0, 14, 0, 3.2, 2, 4, C.dark, 'tabuleiro-ponte'),
    ...[-8, 8].map((x, index) => [
      box(x, 0, 2.2, 2.5, 4, 26, C.stoneLight, `torre-ponte-${index + 1}`),
      box(x, 0, 4, 3.5, 24, 27, C.red, `coroamento-ponte-${index + 1}`),
      beam(x, -1, x - 6.6, -0.3, .55, 4, 23, C.white, `cabo-ponte-${index + 1}-a`),
      beam(x, 1, x + 6.6, .3, .55, 4, 23, C.white, `cabo-ponte-${index + 1}-b`)
    ]).flat(),
    ...[-6, -3, 3, 6].map(x => column(x, 0, .5, 2, 5, C.gold, 'guarda-corpo'))
  ],
  'RS-relation-8440037': [
    box(0, 0, 27, 19, 0, 2.3, C.stoneDark, 'base-gasometro'),
    box(0, 1, 22, 16, 2.3, 13, C.stone, 'galpao-industrial'),
    box(0, 1, 23, 17, 13, 15, C.dark, 'telhado-industrial'),
    round(7, -4, 7.5, 2.3, 37, '#8d7864', 'chamine-gasometro', 16),
    round(7, -4, 9, 35, 38, C.stoneDark, 'boca-chamine', 16),
    ...[-7, 0].map(x => box(x, -7.5, 2.2, .8, 3, 10, C.glassDark, 'janela-industrial'))
  ],
  'MS-relation-14933084': [
    box(0, 0, 28, 19, 0, 2.2, C.water, 'lago-bioparque'),
    box(0, 0, 23, 14, 2.2, 8, C.glassDark, 'aquario-bioparque'),
    box(0, 0, 24, 15, 8, 10, C.glassLight, 'cobertura-vidro'),
    ...[-8, -4, 0, 4, 8].map(x => column(x, -6.8, .75, 2.2, 9.5, C.white, 'estrutura-vidro')),
    ...dome(0, 0, 9, 10, 7, C.glassLight, 'domo-central'),
    box(0, 8, 18, 1.2, 2.2, 4, C.stone, 'passarela-aquario')
  ],
  'MT-relation-10329722': [
    round(0, 0, 30, 0, 2.2, '#8d7758', 'base-chapada', 12),
    poly([[-14, 8], [-10, -3], [-4, -8], [0, -4], [4, -9], [9, -4], [14, 8]], 2.2, 19, '#b78d5f', 'serra-principal'),
    poly([[-10, 6], [-6, -2], [-2, -5], [2, -2], [6, 6]], 19, 28, '#d6ae78', 'pico-central'),
    poly([[-4, 5], [-1, -2], [3, -3], [7, 5]], 28, 34, '#e2c18f', 'pico-alto'),
    ...tree(-11, 8, 13, C.green, 'vegetacao-chapada')
  ],
  'GO-way-225035021': churchModel({ towers: 1, color: '#e8dfc9', roof: '#a66b4f' }),
  'DF-way-66379902': [
    round(0, 0, 28, 0, 2.2, C.stoneDark, 'esplanada-catedral', 20),
    round(0, 0, 20, 2.2, 5, C.glassDark, 'base-catedral', 20),
    ...Array.from({ length: 12 }, (_, i) => {
      const angle = (i / 12) * Math.PI * 2;
      const inner = 5.6;
      const outer = 10.6;
      return beam(Math.cos(angle) * outer, Math.sin(angle) * outer, Math.cos(angle + .16) * inner, Math.sin(angle + .16) * inner, 1.1, 5, 29, C.stoneLight, `coluna-curva-${i + 1}`);
    }),
    round(0, 0, 7.5, 25, 30, C.glassLight, 'anel-superior', 16),
    round(0, 0, 2.4, 30, 34, C.gold, 'lanternim-catedral'),
    ...[-9, -3, 3, 9].map(x => box(x, 12, 1, 1, 2.2, 5, C.stone, 'marco-plaza'))
  ]
};

const CATEGORY_MODELS = {
  Natureza: naturePark(),
  Praia: [
    box(0, 0, 28, 20, 0, 1.8, C.sand, 'areia-praia'),
    box(0, 8, 26, 3, 1.8, 2.4, C.water, 'linha-agua'),
    ...tree(-8, -5, 22, C.green, 'coqueiro-praia-1'),
    ...tree(8, -4, 19, C.greenDark, 'coqueiro-praia-2'),
    box(0, -9, 8, 2, 1.8, 6, C.stoneLight, 'quiosque')
  ],
  Museu: neoclassicalMuseum(),
  História: churchModel({ towers: 2 }),
  Cultura: [
    box(0, 0, 25, 18, 0, 2.5, C.dark, 'plaza-cultural'),
    box(-6, 0, 12, 14, 2.5, 12, C.glassDark, 'bloco-cultural'),
    box(6, 0, 12, 14, 2.5, 10, C.red, 'bloco-anexo'),
    beam(-12, -8, 12, -8, 2.2, 12, 15, C.gold, 'marquise-cultural')
  ],
  Arquitetura: [
    box(0, 0, 24, 18, 0, 2.5, C.stoneDark, 'base-arquitetura'),
    box(0, 0, 12, 12, 2.5, 23, C.glassDark, 'torre-principal'),
    box(0, 0, 15, 15, 23, 26, C.glassLight, 'cobertura-torre'),
    column(0, 0, 3.2, 26, 32, C.gold, 'pinaculo')
  ]
};

const MODEL_NAMES = {
  'RO-node-2795169460': 'Estação ferroviária e locomotiva',
  'AC-way-135211678': 'Parque e copa de árvores',
  'AM-way-794449274': 'Teatro com cúpula e colunata',
  'RR-way-380105330': 'Orla e pavilhão ribeirinho',
  'PA-way-40527189': 'Teatro neoclássico',
  'AP-relation-1336144': 'Fortaleza com bastiões',
  'TO-relation-3499188': 'Obelisco e praça radial',
  'MA-way-409328630': 'Palácio colonial',
  'PI-way-556077869': 'Museu e pavilhão',
  'CE-relation-5626526': 'Centro cultural contemporâneo',
  'RN-relation-397020': 'Dunas e coqueiros',
  'PB-node-2902104298': 'Igreja histórica',
  'PE-node-6498839844': 'Marco e rosa dos ventos',
  'AL-node-812528777': 'Palácio Floriano Peixoto com pórtico',
  'SE-way-93284690': 'Oceanário e tanques',
  'BA-way-59224731': 'Duas torres e passarela art déco',
  'MG-way-559449115': 'Praça, fonte e obelisco',
  'ES-way-298241604': 'Convento sobre elevação',
  'RJ-node-4919986733': 'Monumento com braços abertos',
  'SP-way-1370081491': 'Galeria suspensa do MASP',
  'PR-way-607776738': 'Estufa botânica envidraçada',
  'SC-way-376367899': 'Ponte suspensa e torres',
  'RS-relation-8440037': 'Complexo industrial e chaminé',
  'MS-relation-14933084': 'Aquário e estrutura de vidro',
  'MT-relation-10329722': 'Formações rochosas da Chapada',
  'GO-way-225035021': 'Igreja histórica de Pirenópolis',
  'DF-way-66379902': 'Catedral de estrutura radial'
};

// 7 casas decimais (~1 cm) reduzem o JSON enviado ao worker sem perda visível.
const round7 = value => Math.round(value * 1e7) / 1e7;

function ringForPart(lon, lat, part, metersPerPixel) {
  const longitudeMeters = 111320 * Math.max(.01, Math.cos(lat * Math.PI / 180));
  const latitudeMeters = 111320;
  const coordinates = part.points.map(([x, y]) => [
    round7(lon + (x * metersPerPixel) / longitudeMeters),
    round7(lat + (y * metersPerPixel) / latitudeMeters)
  ]);
  if (coordinates.length < 3) return null;
  const first = coordinates[0];
  const last = coordinates[coordinates.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) coordinates.push(first);
  return coordinates;
}

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}

export function touristModelCollection(points = [], { zoom = 4, colors = {}, groundOf = () => 0 } = {}) {
  const numericZoom = Number(zoom);
  const safeZoom = Number.isFinite(numericZoom) ? clamp(numericZoom, 0, 20) : 4;
  const sizeScale = clamp(.56 + (safeZoom - 3) * .105, .52, 1.28);
  const features = points.flatMap(point => {
    const lat = Number(point?.lat);
    const lon = Number(point?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) return [];

    const latitudeScale = Math.max(0.01, Math.cos(lat * Math.PI / 180));
    const metersPerPixel = (78271.517 * latitudeScale / 2 ** safeZoom) * sizeScale;
    const rawGround = Number(groundOf(point));
    const ground = Number.isFinite(rawGround) ? Math.max(0, rawGround) : 0;
    const modelParts = MODEL_BY_ID[point.id] || CATEGORY_MODELS[point.category] || CATEGORY_MODELS.Arquitetura;
    const isChristRedeemer = point.id === CHRIST_REDEEMER_ID;
    const isLacerdaElevator = point.id === LACERDA_ELEVATOR_ID;
    const modelId = isChristRedeemer ? 'cristo-redentor' : isLacerdaElevator ? 'elevador-lacerda' : `atrativo-${point.id}`;

    return modelParts.flatMap(part => {
      const coordinates = ringForPart(lon, lat, part, metersPerPixel);
      if (!coordinates) return [];
      const base = ground + part.z0 * metersPerPixel;
      const height = ground + part.z1 * metersPerPixel;
      if (!Number.isFinite(base) || !Number.isFinite(height) || height <= base) return [];
      return [{
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [coordinates] },
        // Propriedades enxutas: nome, município e fonte são obtidos pelo id no cadastro.
        properties: {
          id: point.id,
          lon,
          lat,
          modelId,
          modelTitle: MODEL_NAMES[point.id] || `${point.category || 'Atrativo'} em 3D`,
          modelPart: part.name,
          color: part.color || colors[point.category] || '#7253af',
          base,
          height
        }
      }];
    });
  });
  return { type: 'FeatureCollection', features };
}

export function touristModelSummary(pointId) {
  return MODEL_NAMES[pointId] || 'Modelo turístico 3D estilizado';
}
