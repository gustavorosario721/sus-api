// Renderização pura em Canvas 2D (sem React), testável no Node com contexto simulado.
import { cameraPlaneDirection, isWallVisible, makeView, pointInRings, projectPoint } from './projection.js';
import { ufByCode } from './territories.js';

export function boundsOf(rings) {
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  for (const ring of rings) {
    for (const [x, y] of ring) {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  return [minX, minY, maxX, maxY];
}

export function hitTest(hits, x, y) {
  for (let index = hits.length - 1; index >= 0; index -= 1) {
    const hit = hits[index];
    const [minX, minY, maxX, maxY] = hit.bbox;
    if (x < minX || x > maxX || y < minY || y > maxY) continue;
    if (pointInRings(x, y, hit.rings)) return hit;
  }
  return null;
}

/**
 * Desenho puro em Canvas 2D: pintor por profundidade, paredes visíveis apenas
 * quando voltadas ao observador e rótulos das UFs no nível nacional.
 * Retorna as áreas projetadas para a detecção de toque/clique.
 */
export function drawScene(ctx, model) {
  const { width, height, dpr, prepared, camera, geometry, palette, hoverCode, selectedCode, showLabels } = model;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const background = ctx.createRadialGradient(width / 2, height * 0.42, 8, width / 2, height / 2, Math.max(width, height) * 0.7);
  background.addColorStop(0, palette.bgInner);
  background.addColorStop(1, palette.bgOuter);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);

  const view = makeView({ width, height, ...camera });
  const camDir = cameraPlaneDirection(view);

  const heightOf = item => {
    const info = geometry.get(item.code);
    let h = info ? info.height : 0.006;
    if (item.code === hoverCode) h += 0.03;
    if (item.code === selectedCode) h += 0.015;
    return h;
  };

  const order = prepared.items
    .filter(item => geometry.has(item.code))
    .map(item => {
      const h = heightOf(item);
      const [cx, cy] = item.centroid;
      return { item, h, depth: projectPoint(view, cx, cy, h).depth };
    })
    .sort((a, b) => b.depth - a.depth); // mais distante primeiro

  const hits = [];
  for (const { item, h } of order) {
    const info = geometry.get(item.code);
    const isHover = item.code === hoverCode;
    const isSelected = item.code === selectedCode;

    if (h > 0.01) {
      ctx.beginPath();
      for (const edge of item.edges) {
        if (!isWallVisible(edge, camDir)) continue;
        const a0 = projectPoint(view, edge.ax, edge.ay, 0);
        const b0 = projectPoint(view, edge.bx, edge.by, 0);
        const a1 = projectPoint(view, edge.ax, edge.ay, h);
        const b1 = projectPoint(view, edge.bx, edge.by, h);
        ctx.moveTo(a0.sx, a0.sy);
        ctx.lineTo(b0.sx, b0.sy);
        ctx.lineTo(b1.sx, b1.sy);
        ctx.lineTo(a1.sx, a1.sy);
        ctx.closePath();
      }
      ctx.fillStyle = info.style.wall;
      ctx.fill();
    }

    const screenRings = item.rings.map(ring => ring.map(([x, y]) => {
      const point = projectPoint(view, x, y, h);
      return [point.sx, point.sy];
    }));

    ctx.beginPath();
    for (const ring of screenRings) {
      ring.forEach(([sx, sy], index) => (index ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy)));
      ctx.closePath();
    }
    ctx.fillStyle = info.style.top;
    ctx.fill('evenodd');
    ctx.lineWidth = isSelected ? 2.2 : isHover ? 1.8 : 0.7;
    ctx.strokeStyle = isSelected ? palette.select : isHover ? palette.hover : palette.stroke;
    ctx.stroke();

    hits.push({ code: item.code, rings: screenRings, bbox: boundsOf(screenRings) });
  }

  if (showLabels) {
    ctx.font = '600 11px "Bricolage Grotesque", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = palette.label;
    for (const { item, h } of order) {
      const sigla = ufByCode(item.code)?.sigla;
      if (!sigla) continue;
      const [cx, cy] = item.centroid;
      const point = projectPoint(view, cx, cy, h);
      ctx.shadowColor = palette.bgOuter;
      ctx.shadowBlur = 4;
      ctx.fillText(sigla, point.sx, point.sy);
      ctx.shadowBlur = 0;
    }
  }
  return hits;
}

