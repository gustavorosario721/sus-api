// Geometria e projeção 3D leve, sem dependências externas.
// Os polígonos são planificados com projeção equirretangular centrada no Brasil,
// normalizados para o intervalo [-1, 1] e extrudados em altura proporcional ao indicador.

export const DEG = Math.PI / 180;
export const BRAZIL_CENTER = { lng: -52, lat: -15 };

/** Projeta longitude/latitude reais para o espaço normalizado de uma cena (sem inventar coordenadas). */
export function scenePoint(scene, lng, lat) {
  const [x, y] = planarPoint(lng, lat);
  const { cx, cy, k } = scene.norm;
  return [(x - cx) * k, (y - cy) * k];
}

export function planarPoint(lng, lat, center = BRAZIL_CENTER) {
  return [(lng - center.lng) * Math.cos(center.lat * DEG), lat - center.lat];
}

function polygonsOf(geometry) {
  if (!geometry) return [];
  if (geometry.type === 'Polygon') return [geometry.coordinates];
  if (geometry.type === 'MultiPolygon') return geometry.coordinates;
  return [];
}

/** Reduz o número de vértices de um anel fechado, preservando o fechamento. */
export function decimateRing(ring, maxPoints = 180) {
  if (!Array.isArray(ring) || ring.length <= maxPoints) return ring;
  const step = Math.ceil(ring.length / maxPoints);
  const out = [];
  for (let index = 0; index < ring.length - 1; index += step) out.push(ring[index]);
  if (out.length < 4) return ring;
  out.push(out[0]);
  return out;
}

export function signedArea(ring) {
  let area = 0;
  for (let index = 0; index < ring.length - 1; index += 1) {
    const [x1, y1] = ring[index];
    const [x2, y2] = ring[index + 1];
    area += x1 * y2 - x2 * y1;
  }
  return area / 2;
}

/**
 * Converte FeatureCollection em cena normalizada.
 * Retorna itens com anéis planos, arestas externas com normal para oclusão
 * (faces voltadas ao observador) e centroide aproximado.
 */
export function buildScene(features = [], { codeOf = () => null, maxPoints = 180 } = {}) {
  const items = [];
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;

  for (const feature of features) {
    const code = codeOf(feature);
    const rings = [];
    const outerRings = [];
    for (const polygon of polygonsOf(feature.geometry)) {
      polygon.forEach((ring, ringIndex) => {
        const planar = decimateRing(ring, maxPoints).map(([lng, lat]) => planarPoint(lng, lat));
        for (const [x, y] of planar) {
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
        }
        rings.push(planar);
        if (ringIndex === 0) outerRings.push(planar);
      });
    }
    if (!rings.length) continue;
    items.push({ code, feature, rings, outerRings, edges: [], centroid: [0, 0] });
  }

  const width = maxX - minX;
  const height = maxY - minY;
  const k = width || height ? 2 / Math.max(width, height) : 1;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const norm = ([x, y]) => [(x - cx) * k, (y - cy) * k];

  for (const item of items) {
    item.rings = item.rings.map(ring => ring.map(norm));
    item.edges = [];
    let sumX = 0; let sumY = 0; let count = 0;
    for (const outer of item.outerRings) {
      const ring = outer.map(norm);
      const ccw = signedArea(ring) > 0;
      for (let index = 0; index < ring.length - 1; index += 1) {
        const [ax, ay] = ring[index];
        const [bx, by] = ring[index + 1];
        const dx = bx - ax; const dy = by - ay;
        // Normal externa: depende da orientação do anel.
        const nx = ccw ? dy : -dy;
        const ny = ccw ? -dx : dx;
        item.edges.push({ ax, ay, bx, by, nx, ny });
        sumX += ax; sumY += ay; count += 1;
      }
    }
    item.centroid = count ? [sumX / count, sumY / count] : [0, 0];
  }
  return { items, norm: { cx, cy, k } };
}

/**
 * Câmera: rotação em torno do eixo vertical (yaw), inclinação (tilt),
 * zoom e deslocamento em pixels. Perspectiva simples com distância fixa.
 */
export function makeView({ width, height, yaw = 0, tilt = 55, zoom = 1, panX = 0, panY = 0, distance = 4 }) {
  const yawRad = yaw * DEG;
  const tiltRad = tilt * DEG;
  const base = Math.min(width * 0.46, height * 0.62);
  return {
    cosYaw: Math.cos(yawRad), sinYaw: Math.sin(yawRad),
    cosTilt: Math.cos(tiltRad), sinTilt: Math.sin(tiltRad),
    scale: base * zoom, distance,
    cx: width / 2 + panX, cy: height / 2 + panY,
    yawRad
  };
}

export function projectPoint(view, x, y, z) {
  const x1 = x * view.cosYaw - y * view.sinYaw;
  const y1 = x * view.sinYaw + y * view.cosYaw;
  const screenUp = y1 * view.cosTilt + z * view.sinTilt;
  const toward = -y1 * view.sinTilt + z * view.cosTilt;
  const depth = view.distance - toward;
  const persp = view.distance / depth;
  return { sx: view.cx + x1 * view.scale * persp, sy: view.cy - screenUp * view.scale * persp, depth };
}

/** Direção horizontal da câmera no plano do mapa, já compensada pelo yaw. */
export function cameraPlaneDirection(view) {
  return { x: -view.sinYaw, y: -view.cosYaw };
}

/** Uma parede externa é desenhada somente se a normal aponta para o observador. */
export function isWallVisible(edge, camera) {
  return edge.nx * camera.x + edge.ny * camera.y > 0;
}

/** Regra par-ímpar: funciona com furos e partes múltiplas. */
export function pointInRings(x, y, rings) {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)) inside = !inside;
    }
  }
  return inside;
}
