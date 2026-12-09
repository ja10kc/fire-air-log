import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';

export interface Drop {
  seq: number;
  lat: number;
  lon: number;
  confirmed: boolean;
}

/** ログ一覧でクリックした散水ポイント（n はクリックのたびに増やす。同じログをもう一度押しても中心に戻すため） */
export interface Focus {
  seq: number;
  lat: number;
  lon: number;
  n: number;
}

interface Props {
  track: [number, number][];
  current: { lat: number; lon: number; headingDeg: number | null } | null;
  drops: Drop[];
  focus?: Focus | null;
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

const dropIcon = (d: Drop, selected: boolean) =>
  selected
    ? L.divIcon({
        className: 'drop-icon',
        iconSize: [46, 46],
        iconAnchor: [23, 23],
        html: `<span class="drop drop-selected">${d.seq}</span>`,
      })
    : L.divIcon({
        className: 'drop-icon',
        iconSize: [34, 34],
        iconAnchor: [17, 17],
        html: `<span class="drop ${d.confirmed ? 'drop-ok' : 'drop-pending'}">${d.seq}</span>`,
      });


export default function MapView({ track, current, drops, focus }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const trackLine = useRef<L.Polyline | null>(null);
  const acMarker = useRef<L.Marker | null>(null);
  const dropLayer = useRef<L.LayerGroup | null>(null);
  const [follow, setFollow] = useState(true);
  const centeredOnce = useRef(false);
  const [showTrack, setShowTrack] = useState(true);

  useEffect(() => {
    if (!el.current) return;
    const base = layers();
    const m = L.map(el.current, { center: [36.5, 138], zoom: 6, layers: [base['標準地図']] });
    L.control.layers(base, undefined, { position: 'topright' }).addTo(m);
    L.control.scale({ imperial: false }).addTo(m);
    trackLine.current = L.polyline([], { color: '#E11D1D', weight: 4, opacity: 0.9, dashArray: '10 6' }) // 飛行軌跡は赤（地図の緑・青と区別しやすく）.addTo(m);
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

  // 飛行軌跡の表示・非表示
  useEffect(() => {
    const m = map.current;
    const line = trackLine.current;
    if (!m || !line) return;
    if (showTrack) line.addTo(m);
    else line.remove();
  }, [showTrack]);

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
    for (const d of drops) {
      const selected = focus?.seq === d.seq;
      L.marker([d.lat, d.lon], { icon: dropIcon(d, selected), zIndexOffset: selected ? 900 : 0 })
        .bindTooltip(`#${d.seq}`)
        .addTo(g);
    }
  }, [drops, focus?.seq]);

  /** 全ての散水ポイントが入るように表示する（散水ポイントが無いときは飛行軌跡の全体）。表示できたら true */
  const fitAll = (animate: boolean): boolean => {
    const m = map.current;
    if (!m) return false;
    const pts: [number, number][] = drops.length ? drops.map((d) => [d.lat, d.lon] as [number, number]) : track;
    if (pts.length === 0) return false;
    if (pts.length === 1) m.setView(pts[0], 15, { animate });
    else m.fitBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 16, animate });
    return true;
  };

  // 過去の出動など機体の現在位置が無いときは、開いた時点で全体を表示する
  useEffect(() => {
    if (centeredOnce.current || current) return;
    if (fitAll(false)) centeredOnce.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track, drops, current]);

  // 「全散水ポイントを表示」ボタン
  const onFitAll = () => {
    setFollow(false); // 機体の追従を止めないと、すぐに機体の位置へ戻ってしまう
    centeredOnce.current = true;
    fitAll(true);
  };

  // ログ一覧でクリックした散水ポイント：地図はそのまま（色を変えるだけ）。
  // 地図の枠の外にあるときだけ、縮尺はそのままで地図の中央に表示し直す
  useEffect(() => {
    const m = map.current;
    if (!m || !focus) return;
    const ll = L.latLng(focus.lat, focus.lon);
    // 枠の端ぎりぎりも見えにくいので、少し内側に入っているかで判定する
    if (m.getBounds().pad(-0.05).contains(ll)) return;
    setFollow(false); // 機体の追従を止めないと、すぐに機体の位置へ戻ってしまう
    centeredOnce.current = true;
    m.setView(ll, m.getZoom(), { animate: true });
  }, [focus]);

  return (
    <div className="map-wrap">
      <div ref={el} className="map" />
      <div className="map-btns">
        <button type="button" className="map-btn map-btn-fit" onClick={onFitAll} disabled={drops.length === 0 && track.length === 0}>
          全散水ポイントを表示
        </button>
        <button type="button" className={`map-btn ${showTrack ? 'is-on' : ''}`} onClick={() => setShowTrack((v) => !v)}>
          {showTrack ? '飛行軌跡を消す' : '飛行軌跡を表示'}
        </button>
        {current && (
          <button type="button" className={`map-btn ${follow ? 'is-on' : ''}`} onClick={() => setFollow((f) => !f)}>
            {follow ? '機体を追従中' : '機体を追従する'}
          </button>
        )}
      </div>
    </div>
  );
}
