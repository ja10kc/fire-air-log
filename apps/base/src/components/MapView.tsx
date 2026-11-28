import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';

export interface Drop {
  seq: number;
  lat: number;
  lon: number;
  confirmed: boolean;
}

interface Props {
  track: [number, number][];
  current: { lat: number; lon: number; headingDeg: number | null } | null;
  drops: Drop[];
}

// 地理院タイル（出典の明示のみで利用可。表示中は常に出典を表示する）
const GSI_ATTR = '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noreferrer">地理院タイル</a>';
const layers = () => ({
  標準地図: L.tileLayer('https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png', { maxZoom: 18, attribution: GSI_ATTR }),
  淡色地図: L.tileLayer('https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png', { maxZoom: 18, attribution: GSI_ATTR }),
  航空写真: L.tileLayer('https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg', { maxZoom: 18, attribution: GSI_ATTR }),
});

const aircraftIcon = (heading: number | null) =>
  L.divIcon({
    className: 'ac-icon',
    iconSize: [44, 44],
    iconAnchor: [22, 22],
    html: `<svg width="44" height="44" viewBox="0 0 44 44" style="transform: rotate(${(heading ?? 90) - 90}deg)"><circle cx="22" cy="22" r="20" fill="rgba(20,184,166,0.3)" stroke="#14B8A6" stroke-width="2"/><path d="M36 22 L12 12 L17 22 L12 32 Z" fill="#fff" stroke="#0E1116" stroke-width="1.5" stroke-linejoin="round"/></svg>`,
  });

const dropIcon = (d: Drop) =>
  L.divIcon({
    className: 'drop-icon',
    iconSize: [34, 34],
    iconAnchor: [17, 17],
    html: `<span class="drop ${d.confirmed ? 'drop-ok' : 'drop-pending'}">${d.seq}</span>`,
  });

export default function MapView({ track, current, drops }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const trackLine = useRef<L.Polyline | null>(null);
  const acMarker = useRef<L.Marker | null>(null);
  const dropLayer = useRef<L.LayerGroup | null>(null);
  const [follow, setFollow] = useState(true);
  const centeredOnce = useRef(false);

  useEffect(() => {
    if (!el.current) return;
    const base = layers();
    const m = L.map(el.current, { center: [36.5, 138], zoom: 6, layers: [base['標準地図']] });
    L.control.layers(base, undefined, { position: 'topright' }).addTo(m);
    L.control.scale({ imperial: false }).addTo(m);
    trackLine.current = L.polyline([], { color: '#14B8A6', weight: 3, dashArray: '8 6' }).addTo(m);
    dropLayer.current = L.layerGroup().addTo(m);
    m.on('dragstart', () => setFollow(false));
    map.current = m;
    return () => {
      m.remove();
      map.current = null;
      acMarker.current = null;
    };
  }, []);

  useEffect(() => {
    trackLine.current?.setLatLngs(track);
  }, [track]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    if (!current) {
      acMarker.current?.remove();
      acMarker.current = null;
      return;
    }
    const ll: [number, number] = [current.lat, current.lon];
    if (!acMarker.current) acMarker.current = L.marker(ll, { icon: aircraftIcon(current.headingDeg), zIndexOffset: 1000 }).addTo(m);
    else {
      acMarker.current.setLatLng(ll);
      acMarker.current.setIcon(aircraftIcon(current.headingDeg));
    }
    if (!centeredOnce.current) {
      centeredOnce.current = true;
      m.setView(ll, 14);
    } else if (follow) {
      m.panTo(ll);
    }
  }, [current, follow]);

  useEffect(() => {
    const g = dropLayer.current;
    if (!g) return;
    g.clearLayers();
    for (const d of drops) L.marker([d.lat, d.lon], { icon: dropIcon(d) }).bindTooltip(`#${d.seq}`).addTo(g);
  }, [drops]);

  return (
    <div className="map-wrap">
      <div ref={el} className="map" />
      <button type="button" className={`follow-btn ${follow ? 'is-on' : ''}`} onClick={() => setFollow((f) => !f)}>
        {follow ? '機体を追従中' : '機体を追従する'}
      </button>
    </div>
  );
}
