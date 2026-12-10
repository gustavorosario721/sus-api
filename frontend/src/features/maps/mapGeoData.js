import { municipalityCodeFromFeature, stateCodeFromFeature, ufByCode } from '../../geo3d/territories.js';

export const BRAZIL_BOUNDS = Object.freeze({ west: -75, south: -34, east: -32, north: 6 });

function featureCollection(features = []) {
  return { type: 'FeatureCollection', features };
}

function valueProperties(code, totals) {
  const hasData = totals instanceof Map && totals.has(code);
  return { records: hasData ? totals.get(code) : 0, hasData };
}

export function stateMapCollection(geojson, byUf = new Map()) {
  const features = (geojson?.features || []).flatMap(feature => {
    const code = stateCodeFromFeature(feature);
    const uf = ufByCode(code);
    if (!uf || !feature?.geometry) return [];
    return [{
      ...feature,
      id: code,
      properties: {
        ...(feature.properties || {}),
        code,
        abbreviation: uf.sigla,
        name: feature.properties?.nome || feature.properties?.name || feature.properties?.NM_UF || uf.nome,
        ...valueProperties(code, byUf)
      }
    }];
  });
  return featureCollection(features);
}

export function municipalityMapCollection(geojson, byMunicipality = new Map()) {
  const features = (geojson?.features || []).flatMap(feature => {
    const code = municipalityCodeFromFeature(feature);
    if (!code || !feature?.geometry) return [];
    return [{
      ...feature,
      id: code,
      properties: {
        ...(feature.properties || {}),
        code,
        stateCode: code.slice(0, 2),
        name: feature.properties?.nome || feature.properties?.name || feature.properties?.NM_MUN || `Município ${code}`,
        ...valueProperties(code, byMunicipality)
      }
    }];
  });
  return featureCollection(features);
}

export function facilityPointCollection(points = []) {
  const features = points.flatMap(point => {
    const { lat, lng } = point || {};
    if (!Number.isFinite(lat) || !Number.isFinite(lng)
      || lat < BRAZIL_BOUNDS.south || lat > BRAZIL_BOUNDS.north
      || lng < BRAZIL_BOUNDS.west || lng > BRAZIL_BOUNDS.east) return [];
    return [{
      type: 'Feature',
      id: String(point.id),
      geometry: { type: 'Point', coordinates: [lng, lat] },
      properties: {
        id: String(point.id || ''),
        name: String(point.name || 'Estabelecimento sem nome informado'),
        category: String(point.category || 'Estabelecimento de saúde'),
        city: String(point.city || 'Município não informado'),
        uf: String(point.uf || '').toUpperCase()
      }
    }];
  });
  return featureCollection(features);
}

export function touristPointCollection(points = []) {
  return featureCollection(points.map(point => ({
    type: 'Feature',
    id: point.id,
    geometry: { type: 'Point', coordinates: [point.lon, point.lat] },
    properties: {
      id: point.id,
      name: point.name,
      municipality: point.municipality,
      uf: point.uf,
      category: point.category,
      source: point.source,
      sourceUrl: point.sourceUrl
    }
  })));
}

export function geometryBounds(geometry) {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  const visit = value => {
    if (!Array.isArray(value)) return;
    if (value.length >= 2 && Number.isFinite(value[0]) && Number.isFinite(value[1])) {
      west = Math.min(west, value[0]);
      east = Math.max(east, value[0]);
      south = Math.min(south, value[1]);
      north = Math.max(north, value[1]);
      return;
    }
    for (const child of value) visit(child);
  };
  visit(geometry?.coordinates);
  return Number.isFinite(west) ? [[west, south], [east, north]] : null;
}
