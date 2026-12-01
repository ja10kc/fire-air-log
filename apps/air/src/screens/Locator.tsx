import { useEffect, useMemo, useRef, useState } from 'react';
import { collection, doc, limit, onSnapshot, orderBy, query, serverTimestamp, Timestamp, where, writeBatch } from 'firebase/firestore';
import {
  APP_VERSION,
  ageSeconds,
  db,
  fmtHMS,
  getDeviceId,
  missionLabel,
  msToKt,
  toDate,
  useHeartbeat,
  useNow,
  usePersistedState,
  type Device,
  type Log,
  type Mission,
} from '@fal/shared';
import Header, { useOnline } from '../components/Header';
import { useKeepAwake } from '../lib/keepAwake';

interface Props {
  missionId: string;
  deviceName: string;
}

const INTERVALS = [5, 10, 30];
/** この秒数より古い測位は「受信待ち」とみなす */
const FIX_STALE_SEC = 15;

export default function Locator({ missionId, deviceName }: Props) {
  const now = useNow(1000);
  const online = useOnline();
  const [interval, setIntervalSec] = usePersistedState<number>('fal.locator.interval', 5);
  const [paused, setPaused] = useState(false);
  const wakeOk = useKeepAwake(!paused);
  useHeartbeat(missionId, 'locator', deviceName);

  const [fix, setFix] = useState<GeolocationPosition | null>(null);
  const [geoError, setGeoError] = useState<GeolocationPositionError | null>(null);
  const [issued, setIssued] = useState(0);
  const [acked, setAcked] = useState(0);
  const [lastAck, setLastAck] = useState<number | null>(null);
  const [writeError, setWriteError] = useState('');
  const [mission, setMission] = useState<Mission | null>(null);
  const [partner, setPartner] = useState<Device | null>(null);
  const [latestLog, setLatestLog] = useState<{ log: Log; pending: boolean } | null>(null);

  // タイマー内から最新値を参照するための入れ物
  const fixRef = useRef<GeolocationPosition | null>(null);
  const pausedRef = useRef(paused);
  const intervalRef = useRef(interval);
  const lastSentRef = useRef(0);
  pausedRef.current = paused;
  intervalRef.current = interval;

  const deviceId = useMemo(() => getDeviceId(), []);

  // GPS の監視
  useEffect(() => {
    if (!('geolocation' in navigator)) return;
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        fixRef.current = pos;
        setFix(pos);
        setGeoError(null);
      },
      (err) => setGeoError(err),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, []);

  // 1秒ごとに、送信間隔が来ていれば位置を書き込む
  useEffect(() => {
    const t = setInterval(() => {
      const pos = fixRef.current;
      if (pausedRef.current || !pos) return;
      const fixAge = (Date.now() - pos.timestamp) / 1000;
      if (fixAge > FIX_STALE_SEC) return;
      if (Date.now() - lastSentRef.current < intervalRef.current * 1000) return;
      lastSentRef.current = Date.now();

      const { latitude, longitude, accuracy, altitude, altitudeAccuracy, speed, heading } = pos.coords;
      const p = {
        lat: latitude,
        lon: longitude,
        accuracyM: Math.round(accuracy),
        gpsAltM: altitude === null ? null : Math.round(altitude),
        altAccM: altitudeAccuracy === null ? null : Math.round(altitudeAccuracy),
        speedKt: speed === null || Number.isNaN(speed) ? null : Math.round(msToKt(speed)),
        headingDeg: heading === null || Number.isNaN(heading) ? null : Math.round(heading),
        capturedAt: Timestamp.fromMillis(pos.timestamp),
        receivedAt: serverTimestamp(),
        deviceId,
      };
      const batch = writeBatch(db);
      batch.set(doc(collection(db, 'missions', missionId, 'positions')), p);
      batch.set(
        doc(db, 'missions', missionId, 'devices', deviceId),
        { role: 'locator', name: deviceName, lastSeenAt: serverTimestamp(), lastPosition: p, appVersion: APP_VERSION },
        { merge: true },
      );
      setIssued((n) => n + 1);
      // 通信断の間は端末内に保留され、回復するとまとめて送信されて完了する
      batch
        .commit()
        .then(() => {
          setAcked((n) => n + 1);
          setLastAck(Date.now());
          setWriteError('');
        })
        .catch((err) => setWriteError(`送信エラー（${err.code}）`));
    }, 1000);
    return () => clearInterval(t);
  }, [missionId, deviceId, deviceName]);

  // 出動情報・相棒端末・最新ログ
  useEffect(() => onSnapshot(doc(db, 'missions', missionId), (s) => setMission(s.exists() ? (s.data() as Mission) : null)), [missionId]);
  useEffect(
    () =>
      onSnapshot(query(collection(db, 'missions', missionId, 'devices'), where('role', '==', 'input')), (snap) => {
        let best: Device | null = null;
        for (const d of snap.docs) {
          const v = d.data({ serverTimestamps: 'estimate' }) as Device;
          if (!best || (toDate(v.lastSeenAt)?.getTime() ?? 0) > (toDate(best.lastSeenAt)?.getTime() ?? 0)) best = v;
        }
        setPartner(best);
      }),
    [missionId],
  );
  useEffect(
    () =>
      onSnapshot(
        query(collection(db, 'missions', missionId, 'logs'), orderBy('sentAt', 'desc'), limit(1)),
        { includeMetadataChanges: true },
        (snap) => {
          const d = snap.docs[0];
          setLatestLog(d ? { log: d.data({ serverTimestamps: 'estimate' }) as Log, pending: d.metadata.hasPendingWrites } : null);
        },
      ),
    [missionId],
  );

  const queue = issued - acked;
  const fixAge = fix ? (now - fix.timestamp) / 1000 : Infinity;
  const sinceAck = lastAck ? Math.round((now - lastAck) / 1000) : null;

  let tone: 'ok' | 'warn' | 'idle' = 'ok';
  let title = '位置を送信中';
  let sub = sinceAck === null ? '最初の送信を待っています' : `最終送信 ${sinceAck}秒前`;
  if (paused) {
    tone = 'idle';
    title = '一時停止中';
    sub = '基地PCの地図では位置が止まって見えます';
  } else if (geoError && geoError.code === geoError.PERMISSION_DENIED) {
    tone = 'warn';
    title = '位置情報が許可されていません';
    sub = '設定 → プライバシー → 位置情報サービス で、このアプリ（Safari）を「許可」にしてください';
  } else if (fixAge > FIX_STALE_SEC) {
    tone = 'warn';
    title = 'GPS受信待ち';
    sub = '窓際に移動するか、しばらく待ってください';
  } else if (!online || queue > 1) {
    tone = 'warn';
    title = '通信待ち';
    sub = '位置は端末内に保留中 · 回復時に自動送信';
  }

  const c = fix?.coords;
  const fresh = fixAge <= FIX_STALE_SEC;
  const partnerAge = ageSeconds(partner?.lastSeenAt, now);

  return (
    <div className="screen">
      <Header title="位置送信端末" deviceName={deviceName} label={missionLabel(mission)}>
        <span className="row gap-6">
          <span className={`dot ${fresh ? 'dot-ok' : 'dot-warn'}`} aria-hidden="true" />
          GPS
        </span>
      </Header>

      <div className="loc-body">
        <section className={`hero hero-${tone}`} aria-live="polite">
          <div className="row gap-20">
            <span className="hero-ring" aria-hidden="true">
              <span className="hero-core" />
            </span>
            <div className="col gap-6">
              <span className="hero-title">{title}</span>
              <span className="hero-sub">{sub}</span>
              <span className="mono small muted">
                送信済 {acked} 件 · 端末内保留 {queue} 件 · 画面ロック防止 {wakeOk ? 'ON' : 'OFF（自動ロックを「なし」に）'}
              </span>
            </div>
          </div>
          <div className="row gap-12">
            <span className="small" style={{ width: 70 }}>
              送信間隔
            </span>
            <div className="preset-grid grow">
              {INTERVALS.map((v) => (
                <button
                  key={v}
                  type="button"
                  className={`preset preset-tall mono ${interval === v ? 'is-active' : ''}`}
                  aria-pressed={interval === v}
                  onClick={() => setIntervalSec(v)}
                >
                  {v}秒
                </button>
              ))}
            </div>
          </div>
          <p className="interval-note">10時間以上の活動では、送信間隔を10秒以上にしてください（データの上限を超えないため）。</p>
          {writeError && <p className="warn-text">{writeError}</p>}
        </section>

        <section className="panel pos-grid">
          <Stat label="緯度" value={c && fresh ? c.latitude.toFixed(4) : '----'} />
          <Stat label="経度" value={c && fresh ? c.longitude.toFixed(4) : '----'} />
          <Stat label="水平精度" value={c && fresh ? `± ${Math.round(c.accuracy)} m` : '--'} />
          <Stat label="GPS高度（参考値）" value={c && fresh && c.altitude !== null ? `${Math.round(c.altitude * 3.28084).toLocaleString()} ft` : '--'} />
          <Stat label="対地速度" value={c && fresh && c.speed !== null ? `${Math.round(msToKt(c.speed))} kt` : '--'} />
          <Stat label="進行方位" value={c && fresh && c.heading !== null && !Number.isNaN(c.heading) ? `${Math.round(c.heading)}°` : '--'} />
        </section>

        <section className="row gap-14 stretch">
          <div className="panel col gap-10 grow">
            <span className="section-label">相棒端末</span>
            <div className="row gap-10">
              <span className={`dot ${partnerAge !== null && partnerAge <= 60 ? 'dot-ok' : 'dot-warn'}`} aria-hidden="true" />
              <b className="large">
                散水入力端末 {partner ? (partnerAge !== null && partnerAge <= 60 ? '接続中' : '応答なし') : '未接続'}
              </b>
            </div>
            <span className="small mono muted">
              {partner ? `${partner.name} · 最終通信 ${partnerAge ?? '-'}秒前` : '散水入力端末で同じ出動を選んでください'}
            </span>
            {latestLog && (
              <div className={`mini-log ${latestLog.log.status === 'confirmed' ? 'is-confirmed' : 'is-pending'}`}>
                <span>
                  最新ログ <b className="mono">#{latestLog.log.seq} · {fmtHMS(toDate(latestLog.log.sentAt))}</b>
                </span>
                <b>{latestLog.log.voided ? '取消' : latestLog.pending ? '送信中' : latestLog.log.status === 'confirmed' ? '地上確認済' : '地上未確認'}</b>
              </div>
            )}
          </div>
          <div className="panel col gap-8 center join-box">
            <span className="section-label">出動</span>
            <span className="join-label">{missionLabel(mission)}</span>
            <span className="tiny muted">出動が終わると自動で送信を止めます</span>
          </div>
        </section>

        <button type="button" className={`pause-btn ${paused ? 'is-paused' : ''}`} onClick={() => setPaused((p) => !p)}>
          {paused ? '位置送信を再開' : '位置送信を一時停止'}
        </button>

        <p className="note">
          この画面は閉じずに表示したままにしてください。裏に回ると位置の取得・送信が止まります。通信断の間の位置は端末内に保留し、回復時にまとめて送信します。
        </p>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="col gap-2">
      <span className="tiny muted">{label}</span>
      <span className="mono stat-val">{value}</span>
    </div>
  );
}
