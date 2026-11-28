import { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  ageSeconds,
  db,
  fmtHM,
  fmtHMS,
  fmtLatLon,
  ftToM,
  getDeviceId,
  mToFt,
  toDate,
  useHeartbeat,
  useNow,
  usePersistedState,
  useWakeLock,
  TIME_LABELS,
  type Device,
  type Log,
  type Mission,
  type TimeKey,
} from '@fal/shared';
import Header from '../components/Header';

interface Props {
  missionId: string;
  deviceName: string;
  onExit: () => void;
}

interface LogRow {
  id: string;
  data: Log;
  /** まだサーバーに届いていない（端末内に保留中） */
  pending: boolean;
}

interface Counters {
  count: number;
  unit: 'ft' | 'm';
  alt: number;
  vol: number;
}

const ALT_PRESETS = { ft: [300, 500, 800], m: [100, 150, 250] } as const;
const ALT_STEP = { ft: 50, m: 10 } as const;
const ALT_MAX = { ft: 3000, m: 900 } as const;
const VOL_PRESETS = [500, 1000, 2000];
const VOL_STEP = 10;
const TIME_KEYS: TimeKey[] = ['takeoff', 'arrive', 'depart', 'land'];
/** 新しい出動を始めたときの初期値 */
const DEFAULT_COUNTERS: Counters = { count: 1, unit: 'ft', alt: 100, vol: 300 };
/** この秒数より古い位置は GPS 推定に使わない */
const EST_MAX_AGE_SEC = 60;
/** 地表標高の誤差の見込み（m）。推定値の「±」に加える */
const GROUND_ERR_M = 5;

/** 国土地理院の標高API（出典：国土地理院）。海上やデータ範囲外では null */
async function fetchGroundElevation(lat: number, lon: number, signal: AbortSignal): Promise<number | null> {
  const url = `https://cyberjapandata2.gsi.go.jp/general/dem/scripts/getelevation.php?lon=${lon}&lat=${lat}&outtype=JSON`;
  const res = await fetch(url, { signal });
  const j = (await res.json()) as { elevation?: number | string };
  return typeof j.elevation === 'number' ? j.elevation : null;
}

interface Ground {
  lat: number;
  lon: number;
  /** 地表の標高（m）。取得できなければ null */
  elevM: number | null;
  ok: boolean;
}

export default function Input({ missionId, deviceName, onExit }: Props) {
  const now = useNow(1000);
  useHeartbeat(missionId, 'input', deviceName);
  useWakeLock(true);

  const missionRef = useMemo(() => doc(db, 'missions', missionId), [missionId]);
  const logsCol = useMemo(() => collection(db, 'missions', missionId, 'logs'), [missionId]);

  const [mission, setMission] = useState<Mission | null>(null);
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [locator, setLocator] = useState<Device | null>(null);
  const [c, setC] = usePersistedState<Counters>(`fal.input.${missionId}`, DEFAULT_COUNTERS);
  const [pilot, setPilot] = useState('');
  const [site, setSite] = useState('');
  const [pilots, setPilots] = usePersistedState<string[]>('fal.pilots', []);
  const [error, setError] = useState('');
  const [cooldown, setCooldown] = useState(false);
  const [ground, setGround] = useState<Ground | null>(null);
  const lastGroundFetch = useRef<{ lat: number; lon: number; at: number } | null>(null);
  const infoLoaded = useRef(false);
  const countSynced = useRef(false);

  // 出動の基本情報
  useEffect(
    () =>
      onSnapshot(
        missionRef,
        (snap) => {
          if (!snap.exists()) return;
          const m = snap.data({ serverTimestamps: 'estimate' }) as Mission;
          setMission(m);
          if (!infoLoaded.current) {
            infoLoaded.current = true;
            setPilot(m.pilot ?? '');
            setSite(m.site ?? '');
          }
        },
        (err) => setError(`出動情報を読み込めません（${err.code}）`),
      ),
    [missionRef],
  );

  // 散水ログ（送信中→未確認→確認済の切り替えも受け取る）
  useEffect(
    () =>
      onSnapshot(
        query(logsCol, orderBy('seq', 'desc')),
        { includeMetadataChanges: true },
        (snap) => {
          const rows: LogRow[] = snap.docs.map((d) => ({
            id: d.id,
            data: d.data({ serverTimestamps: 'estimate' }) as Log,
            pending: d.metadata.hasPendingWrites,
          }));
          setLogs(rows);
          // 再インストール時などに、次の散水回数をサーバー上の最大値に合わせる（初回のみ）
          if (!countSynced.current && !snap.metadata.fromCache) {
            countSynced.current = true;
            const max = rows.reduce((m, r) => Math.max(m, r.data.seq), 0);
            setC((prev) => (prev.count <= max ? { ...prev, count: max + 1 } : prev));
          }
        },
        (err) => setError(`ログを読み込めません（${err.code}）`),
      ),
    [logsCol, setC],
  );

  // 相棒の位置送信端末
  useEffect(
    () =>
      onSnapshot(query(collection(db, 'missions', missionId, 'devices'), where('role', '==', 'locator')), (snap) => {
        let best: Device | null = null;
        for (const d of snap.docs) {
          const v = d.data({ serverTimestamps: 'estimate' }) as Device;
          const t = toDate(v.lastSeenAt)?.getTime() ?? 0;
          if (!best || t > (toDate(best.lastSeenAt)?.getTime() ?? 0)) best = v;
        }
        setLocator(best);
      }),
    [missionId],
  );

  // 位置送信端末の最新位置の地表標高を取得（10秒に1回まで。30m以上動いたときだけ）
  const lpLat = locator?.lastPosition?.lat;
  const lpLon = locator?.lastPosition?.lon;
  useEffect(() => {
    if (lpLat === undefined || lpLon === undefined) return;
    const prev = lastGroundFetch.current;
    if (prev) {
      const movedM = Math.hypot((lpLat - prev.lat) * 111_000, (lpLon - prev.lon) * 91_000);
      if (Date.now() - prev.at < 10_000 || movedM < 30) return;
    }
    lastGroundFetch.current = { lat: lpLat, lon: lpLon, at: Date.now() };
    const ctrl = new AbortController();
    fetchGroundElevation(lpLat, lpLon, ctrl.signal)
      .then((elevM) => setGround({ lat: lpLat, lon: lpLon, elevM, ok: true }))
      .catch((err) => {
        if ((err as Error).name !== 'AbortError') setGround({ lat: lpLat, lon: lpLon, elevM: null, ok: false });
      });
    return () => ctrl.abort();
  }, [lpLat, lpLon]);

  const saveInfo = (field: 'pilot' | 'site', value: string) => {
    updateDoc(missionRef, { [field]: value.trim() }).catch((err) => setError(`保存できません（${err.code}）`));
    if (field === 'pilot' && value.trim() && !pilots.includes(value.trim())) {
      setPilots([value.trim(), ...pilots].slice(0, 20));
    }
  };

  const stamp = (k: TimeKey) => {
    updateDoc(missionRef, { [`times.${k}`]: Timestamp.now() }).catch((err) => setError(`保存できません（${err.code}）`));
  };

  const setAlt = (v: number) => setC((p) => ({ ...p, alt: Math.max(0, Math.min(ALT_MAX[p.unit], v)) }));
  const setVol = (v: number) => setC((p) => ({ ...p, vol: Math.max(0, Math.min(5000, v)) }));
  const toUnit = (unit: 'ft' | 'm') =>
    setC((p) => {
      if (p.unit === unit) return p;
      const alt = unit === 'm' ? Math.round(ftToM(p.alt) / 10) * 10 : Math.round(mToFt(p.alt) / 50) * 50;
      return { ...p, unit, alt };
    });

  const send = () => {
    if (cooldown) return;
    const lp = locator?.lastPosition ?? null;
    const fresh = lp && (ageSeconds(lp.capturedAt, Date.now()) ?? Infinity) <= 60;
    const log = {
      seq: c.count,
      altitude: { value: c.alt, unit: c.unit },
      altitudeFt: c.unit === 'ft' ? c.alt : Math.round(mToFt(c.alt)),
      volumeL: c.vol,
      position: fresh && lp ? { lat: lp.lat, lon: lp.lon, capturedAt: lp.capturedAt } : null,
      sentAt: Timestamp.now(),
      receivedAt: serverTimestamp(),
      status: 'sent',
      confirmedAt: null,
      confirmedBy: null,
      deviceId: getDeviceId(),
    };
    // 送信IDを端末で決めるので、再送されても二重登録にならない。通信断でも待たずに次へ進む
    setDoc(doc(logsCol, crypto.randomUUID()), log).catch((err) => setError(`ログを送信できません（${err.code}）`));
    setC((p) => ({ ...p, count: p.count + 1 }));
    // 振動で2回押してしまうのを防ぐ
    setCooldown(true);
    setTimeout(() => setCooldown(false), 1500);
  };

  const sentCount = logs.length;
  const totalVol = logs.reduce((s, r) => s + (r.data.volumeL ?? 0), 0);
  const pendingCount = logs.filter((r) => !r.pending && r.data.status === 'sent').length;
  const confirmedCount = logs.filter((r) => r.data.status === 'confirmed').length;
  const partnerAge = ageSeconds(locator?.lastSeenAt, now);

  // GPS推定の散水高度 ＝ GPS高度（平均海面から）− 地表の標高
  const lp = locator?.lastPosition ?? null;
  const lpAge = lp ? ageSeconds(lp.capturedAt, now) : null;
  let estText = '--';
  let estNote = '位置送信端末の位置がありません';
  let estWarn = true;
  if (lp && lpAge !== null && lpAge <= EST_MAX_AGE_SEC) {
    if (lp.gpsAltM === null) estNote = 'GPS高度が取得できていません';
    else if (!ground) estNote = '地表の標高を取得中…';
    else if (!ground.ok) estNote = '地表の標高を取得できません（通信を確認）';
    else if (ground.elevM === null) estNote = 'この地点の標高データがありません';
    else {
      const aglM = lp.gpsAltM - ground.elevM;
      const val = c.unit === 'ft' ? Math.round(mToFt(aglM) / 10) * 10 : Math.round(aglM);
      estText = `約 ${val.toLocaleString()} ${c.unit}`;
      if (lp.altAccM === null || lp.altAccM === undefined) {
        estNote = '誤差不明';
        estWarn = true;
      } else {
        const errM = lp.altAccM + GROUND_ERR_M;
        const err = c.unit === 'ft' ? Math.round(mToFt(errM) / 10) * 10 : Math.round(errM);
        // GPS高度の誤差が30mを超えるときは黄色で「精度低」と表示する
        estWarn = lp.altAccM > 30;
        estNote = `誤差 ±${err} ${c.unit}${estWarn ? '（精度低）' : ''}`;
      }
    }
  }

  return (
    <div className="screen">
      <Header title="空中消火ログ" deviceName={deviceName} joinCode={mission?.joinCode} onExit={onExit}>
        {!locator || partnerAge === null ? (
          <span className="pill pill-warn">位置端末 未接続</span>
        ) : partnerAge <= 30 ? (
          <span className="pill pill-teal">位置端末 送信中 · {partnerAge}秒前</span>
        ) : (
          <span className="pill pill-warn">位置端末 応答なし · {partnerAge}秒</span>
        )}
      </Header>

      <section className="top" aria-label="入力・操作パネル">
        <div className="panel basic">
          <div className="section-label">基本情報（離陸前に地上で入力）</div>
          <div className="row gap-10">
            <label className="row gap-8 small">
              操縦士名
              <input
                className="field field-sm"
                list="pilot-list"
                value={pilot}
                onChange={(e) => setPilot(e.target.value)}
                onBlur={() => saveInfo('pilot', pilot)}
                placeholder="選択または入力"
              />
              <datalist id="pilot-list">
                {pilots.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
            </label>
            <label className="row gap-8 small grow">
              場所（現場名）
              <input
                className="field field-sm grow"
                value={site}
                onChange={(e) => setSite(e.target.value)}
                onBlur={() => saveInfo('site', site)}
                placeholder="例：○○山 林野火災"
              />
            </label>
          </div>
          <div className="time-grid">
            {TIME_KEYS.map((k) => {
              const d = toDate(mission?.times?.[k] ?? null);
              return (
                <div key={k} className="time-cell">
                  <span className="time-label">{TIME_LABELS[k]}</span>
                  <div className="row between gap-6">
                    <span className={`time-value mono ${d ? '' : 'muted'}`}>{fmtHM(d)}</span>
                    <button type="button" className="btn-small" onClick={() => stamp(k)} aria-label={`${TIME_LABELS[k]}に現在時刻を入力`}>
                      現在
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="air-grid">
          <div className="air-card">
            <div className="air-head">
              <span className="air-title">散水回数</span>
              <span className="tiny muted">送信で自動＋1</span>
            </div>
            <div className="big-value">
              <span className="mono">{c.count}</span>
              <span className="unit">回目</span>
            </div>
            <div className="pm-grid">
              <button type="button" className="pm-btn" aria-label="散水回数を減らす" onClick={() => setC((p) => ({ ...p, count: Math.max(1, p.count - 1) }))}>
                −
              </button>
              <button type="button" className="pm-btn" aria-label="散水回数を増やす" onClick={() => setC((p) => ({ ...p, count: p.count + 1 }))}>
                ＋
              </button>
            </div>
            <div className="air-foot">
              累計 {sentCount} 回<br />
              {totalVol.toLocaleString()} L
            </div>
          </div>

          <div className="air-card">
            <div className="air-head">
              <span className="air-title">散水高度</span>
              <div className="seg" role="group" aria-label="高度の単位">
                {(['ft', 'm'] as const).map((u) => (
                  <button key={u} type="button" className={c.unit === u ? 'is-active' : ''} aria-pressed={c.unit === u} onClick={() => toUnit(u)}>
                    {u}
                  </button>
                ))}
              </div>
            </div>
            <div className="big-value">
              <span className="mono">{c.alt}</span>
              <span className="unit">{c.unit}</span>
            </div>
            <div
              className="est"
              title="GPS高度から国土地理院の標高データを差し引いた参考値です"
              style={{ textAlign: 'center', fontSize: 13, lineHeight: 1.35, color: estWarn ? '#ffc266' : '#c9d1dc' }}
            >
              GPS推定 <b className="mono" style={{ fontSize: 16 }}>{estText}</b>
              <br />
              <span className="tiny muted">
                {estNote} · 標高：国土地理院
              </span>
            </div>
            <div className="pm-grid">
              <button type="button" className="pm-btn" aria-label="高度を下げる" onClick={() => setAlt(c.alt - ALT_STEP[c.unit])}>
                −
              </button>
              <button type="button" className="pm-btn" aria-label="高度を上げる" onClick={() => setAlt(c.alt + ALT_STEP[c.unit])}>
                ＋
              </button>
            </div>
            <div className="preset-grid">
              {ALT_PRESETS[c.unit].map((v) => (
                <button key={v} type="button" className={`preset mono ${c.alt === v ? 'is-active' : ''}`} aria-pressed={c.alt === v} onClick={() => setAlt(v)}>
                  {v}
                </button>
              ))}
            </div>
          </div>

          <div className="air-card">
            <div className="air-head">
              <span className="air-title">散水量</span>
              <span className="tiny muted">±{VOL_STEP} L</span>
            </div>
            <div className="big-value">
              <span className="mono">{c.vol}</span>
              <span className="unit">L</span>
            </div>
            <div className="pm-grid">
              <button type="button" className="pm-btn" aria-label="散水量を減らす" onClick={() => setVol(c.vol - VOL_STEP)}>
                −
              </button>
              <button type="button" className="pm-btn" aria-label="散水量を増やす" onClick={() => setVol(c.vol + VOL_STEP)}>
                ＋
              </button>
            </div>
            <div className="preset-grid">
              {VOL_PRESETS.map((v) => (
                <button key={v} type="button" className={`preset mono ${c.vol === v ? 'is-active' : ''}`} aria-pressed={c.vol === v} onClick={() => setVol(v)}>
                  {v}
                </button>
              ))}
            </div>
          </div>
        </div>

        <button type="button" className={`send-btn ${cooldown ? 'is-cooldown' : ''}`} onClick={send} disabled={cooldown}>
          <span className="send-main">{cooldown ? '送信しました' : 'ログ追加・送信'}</span>
          <span className="send-sub mono">
            #{c.count} · {c.alt}
            {c.unit} · {c.vol}L → 基地PC
          </span>
        </button>
        {error && (
          <p className="warn-text" role="alert" onClick={() => setError('')}>
            {error}（タップで閉じる）
          </p>
        )}
      </section>

      <section className="logs" aria-label="散水ログと地上フィードバック">
        <div className="logs-head">
          <span className="row gap-10">
            <b>散水ログ</b>
            <span className="small muted">新しい順</span>
          </span>
          <span className="row gap-8 small">
            <span className="badge badge-pending">未確認 {pendingCount}</span>
            <span className="badge badge-confirmed">地上確認済 {confirmedCount}</span>
          </span>
        </div>
        <div className="log-list">
          {logs.length === 0 && <div className="empty">まだログはありません。「ログ追加・送信」で記録します。</div>}
          {logs.map((r) => {
            const state = r.pending ? 'sending' : r.data.status === 'confirmed' ? 'confirmed' : 'pending';
            const pos = r.data.position;
            return (
              <div key={r.id} className={`log-card is-${state}`}>
                <span className="log-n mono">#{r.data.seq}</span>
                <span className="log-cell">
                  <span className="log-label">送信時刻</span>
                  <span className="log-val mono">{fmtHMS(toDate(r.data.sentAt))}</span>
                  <span className="log-pos mono">{pos ? fmtLatLon(pos.lat, pos.lon) : '位置なし'}</span>
                </span>
                <span className="log-cell">
                  <span className="log-label">高度</span>
                  <span className="log-val mono">
                    {r.data.altitude.value} {r.data.altitude.unit}
                  </span>
                </span>
                <span className="log-cell">
                  <span className="log-label">散水量</span>
                  <span className="log-val mono">{r.data.volumeL.toLocaleString()} L</span>
                </span>
                <span className="log-badge">
                  {state === 'confirmed' && (
                    <>
                      <b>✓ 地上確認済</b>
                      <span className="tiny mono">
                        {fmtHMS(toDate(r.data.confirmedAt))} {r.data.confirmedBy ?? ''}
                      </span>
                    </>
                  )}
                  {state === 'pending' && (
                    <>
                      <b>地上未確認</b>
                      <span className="tiny">送信済・確認待ち</span>
                    </>
                  )}
                  {state === 'sending' && (
                    <>
                      <b>送信中…</b>
                      <span className="tiny">電波回復で自動送信</span>
                    </>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
