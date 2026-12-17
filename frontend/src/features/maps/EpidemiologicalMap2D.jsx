import { GeoJSON, MapContainer, TileLayer } from 'react-leaflet';
import { stateCodeFromFeature } from '../../geo3d/territories.js';
import { formatNumber } from '../../lib/data.js';

function stateStyle(feature, totals, maxValue) {
  const value = totals.get(stateCodeFromFeature(feature));
  if (value === undefined) return { color: '#e3edf1', weight: 1, fillColor: '#dce7eb', fillOpacity: 0.84 };
  const fraction = Math.min(1, value / maxValue);
  return {
    color: '#ffffff', weight: 1.1,
    fillColor: fraction > 0.72 ? '#126c80' : fraction > 0.42 ? '#39a0ae' : fraction > 0.16 ? '#83cbd0' : '#c0e4e5',
    fillOpacity: 0.9
  };
}

export default function EpidemiologicalMap2D({ geojson, totals, maxValue, unitLabel = 'casos prováveis' }) {
  const bindArea = (feature, layer) => {
    const properties = feature?.properties || {};
    const code = stateCodeFromFeature(feature);
    const name = properties.nome || properties.name || properties.NM_UF || 'UF ' + (code || '');
    const value = totals.get(code);
    const content = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = name;
    const amount = document.createElement('div');
    amount.textContent = value === undefined ? 'Sem registros no recorte consultado' : formatNumber(value) + ' ' + unitLabel;
    content.append(title, amount);
    layer.bindPopup(content);
  };

  return <div className="map-frame epidemiology-map-frame">
    <MapContainer center={[-14.2, -51.9]} zoom={4} minZoom={3} maxZoom={10} scrollWheelZoom preferCanvas>
      <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
      <GeoJSON data={geojson} style={feature => stateStyle(feature, totals, maxValue)} onEachFeature={bindArea} />
    </MapContainer>
  </div>;
}
