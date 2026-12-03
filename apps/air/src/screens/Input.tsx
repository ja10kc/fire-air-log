import { useEffect, useMemo, useRef, useState } from 'react';
import {
  arrayRemove,
  arrayUnion,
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
  editLog,
  endMission,
  missionLabel,
  isActive,
  lastRevision,
  originalSeqOf,
  voidLog,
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
  TIME_LABELS,
  type Device,
  type Log,
  type Mission,
  type TimeKey,
} from '@fal/shared';
import Header from '../components/Header';
import EditLogDialog from '../components/EditLogDialog';
import PilotDialog from '../components/PilotDialog';
import TimeDialog from '../components/TimeDialog';
import ConfirmDialog from '../components/ConfirmDialog';
import { useKeepAwake } from '../lib/keepAwake';

interface Props {
  missionId: string;
  deviceName: string;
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

const ALT_PRESETS = { ft: [80, 100, 120], m: [25, 30, 35] } as const;
const ALT_STEP = { ft: 10, m: 5 } as const;
const ALT_MAX = { ft: 3000, m: 900 } as const;
const VOL_PRESETS = [200, 300, 400];
const VOL_STEP = 50;
const TIME_KEYS: TimeKey[] = ['takeoff', 'arrive', 'depart', 'land'];
/** 新しい出動を始めたときの初期値 */
const DEFAULT_COUNTERS: Counters = { count: 1, unit: 'ft', alt: 100, vol: 300 };
/** 2段階送信：確定ボタンを押せる秒数 */
const ARM_SECONDS = 3;
/** 2段階送信：1回目の押下から確定ボタンが押せるようになるまで（ミリ秒）。振動による2度押しを防ぐ */
const ARM_GUARD_MS = 400;
/** ログのカードを長押しして修正画面を開くまで（ミリ秒） */
const LONG_PRESS_MS = 600;
/** この秒数より古い位置は GPS 推定に使わない */
const EST_MAX_AGE_SEC = 60;
/** 散水位置に使う自分のGPSの古さの上限（秒） */
const OWN_FIX_MAX_AGE_SEC = 15;
/** 自分のGPSが無いとき、代わりに使う位置送信端末の位置の古さの上限（秒） */
const LOCATOR_FIX_MAX_AGE_SEC = 60;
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

export default function Input({ missionId, deviceName }: Props) {
  const now = useNow(1000);
  useHeartbeat(missionId, 'input', deviceName);
  useKeepAwake(true);

  const missionRef = useMemo(() => doc(db, 'missions', missionId), [missionId]);
  const logsCol = useMemo(() => collection(db, 'missions', missionId, 'logs'), [missionId]);

  const [mission, setMission] = useState<Mission | null>(null);
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [locator, setLocator] = useState<Device | null>(null);
  const [c, setC] = usePersistedState<Counters>(`fal.input.${missionId}`, DEFAULT_COUNTERS);
  const [site, setSite] = useState('');
  const [pilots, setPilots] = useState<string[]>([]);
  const [pilotOpen, setPilotOpen] = useState(false);
  const [timeKey, setTimeKey] = useState<TimeKey | null>(null);
  /** 出動終了の確認（着陸時刻を入れたとき、または「出動終了」ボタン） */
  const [endAsk, setEndAsk] = useState<null | 'landed' | 'button'>(null);
  const [error, setError] = useState('');
  const [cooldown, setCooldown] = useState(false);
  const [armLeft, setArmLeft] = useState(0);
  const [armReady, setArmReady] = useState(false);
  const [editing, setEditing] = useState<LogRow | null>(null);
  const armTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastActiveMax = useRef<number | null>(null);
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
        // 取消したログは番号が重なることがあるので、送信時刻の新しい順に並べる
        query(logsCol, orderBy('sentAt', 'desc')),
        { includeMetadataChanges: true },
        (snap) => {
          const rows: LogRow[] = snap.docs.map((d) => ({
            id: d.id,
            data: d.data({ serverTimestamps: 'estimate' }) as Log,
            pending: d.metadata.hasPendingWrites,
          }));
          setLogs(rows);
          const max = rows.filter((r) => isActive(r.data)).reduce((m, r) => Math.max(m, r.data.seq), 0);
          // 再インストール時などに、次の散水回数をサーバー上の最大値に合わせる（初回のみ）
          if (!countSynced.current && !snap.metadata.fromCache) {
            countSynced.current = true;
            setC((prev) => (prev.count <= max ? { ...prev, count: max + 1 } : prev));
          } else if (lastActiveMax.current !== null && max !== lastActiveMax.current) {
            // 送信・取消（番号詰め）で番号が変わったら、次の散水回数を合わせる
            setC((prev) => ({ ...prev, count: max + 1 }));
          }
          lastActiveMax.current = max;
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

  // 散水用iPad自身のGPS（散水位置はこれを使う。取れないときは位置送信端末の位置で代用）
  const [ownFix, setOwnFix] = useState<GeolocationPosition | null>(null);
  const [ownGeoErr, setOwnGeoErr] = useState<GeolocationPositionError | null>(null);
  useEffect(() => {
    if (!('geolocation' in navigator)) return;
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        setOwnFix(pos);
        setOwnGeoErr(null);
      },
      (err) => setOwnGeoErr(err),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, []);

  /** 今使える位置（自分のGPS → 位置送信端末の順）。古すぎるものは使わない */
  const pickPosition = (atMs: number) => {
    if (ownFix && (atMs - ownFix.timestamp) / 1000 <= OWN_FIX_MAX_AGE_SEC) {
      const k = ownFix.coords;
      return {
        source: 'input' as const,
        lat: k.latitude,
        lon: k.longitude,
        capturedMs: ownFix.timestamp,
        accM: Number.isFinite(k.accuracy) ? Math.round(k.accuracy) : null,
        gpsAltM: k.altitude ?? null,
        altAccM: k.altitudeAccuracy ?? null,
      };
    }
    const lp0 = locator?.lastPosition;
    const t = toDate(lp0?.capturedAt)?.getTime();
    if (lp0 && t !== undefined && (atMs - t) / 1000 <= LOCATOR_FIX_MAX_AGE_SEC) {
      return {
        source: 'locator' as const,
        lat: lp0.lat,
        lon: lp0.lon,
        capturedMs: t,
        accM: lp0.accuracyM ?? null,
        gpsAltM: lp0.gpsAltM ?? null,
        altAccM: lp0.altAccM ?? null,
      };
    }
    return null;
  };
  const posNow = pickPosition(now);

  // 推定高度に使う地点の地表標高を取得（10秒に1回まで。30m以上動いたときだけ）
  const lpLat = posNow?.lat;
  const lpLon = posNow?.lon;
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

  // 登録済みの操縦士名（全端末で共通）
  const pilotsRef = useMemo(() => doc(db, 'config', 'pilots'), []);
  useEffect(
    () =>
      onSnapshot(pilotsRef, (snap) => {
        const names = (snap.data()?.names as string[] | undefined) ?? [];
        setPilots([...names].sort((a, b) => a.localeCompare(b, 'ja')));
      }),
    [pilotsRef],
  );
  const addPilot = (name: string) => {
    setDoc(pilotsRef, { names: arrayUnion(name) }, { merge: true }).catch((err) => setError(`登録できません（${err.code}）`));
  };
  const removePilot = (name: string) => {
    setDoc(pilotsRef, { names: arrayRemove(name) }, { merge: true }).catch((err) => setError(`削除できません（${err.code}）`));
  };

  const saveInfo = (field: 'pilot' | 'site', value: string) => {
    updateDoc(missionRef, { [field]: value.trim() }).catch((err) => setError(`保存できません（${err.code}）`));
  };

  const setTime = (k: TimeKey, d: Date | null) => {
    updateDoc(missionRef, { [`times.${k}`]: d ? Timestamp.fromDate(d) : null }).catch((err) => setError(`保存できません（${err.code}）`));
    // 空港着陸時間を入れたら、出動を終了するか確認する
    if (k === 'land' && d) setEndAsk('landed');
  };
  const finishMission = () => {
    setEndAsk(null);
    endMission(missionId, deviceName).catch((err) => setError(`出動を終了できません（${err.code}）`));
  };
  const stamp = (k: TimeKey) => setTime(k, new Date());

  const setAlt = (v: number) => setC((p) => ({ ...p, alt: Math.max(0, Math.min(ALT_MAX[p.unit], v)) }));
  const setVol = (v: number) => setC((p) => ({ ...p, vol: Math.max(0, Math.min(5000, v)) }));
  const toUnit = (unit: 'ft' | 'm') =>
    setC((p) => {
      if (p.unit === unit) return p;
      const alt = unit === 'm' ? Math.round(ftToM(p.alt) / 5) * 5 : Math.round(mToFt(p.alt) / 10) * 10;
      return { ...p, unit, alt };
    });

  const send = () => {
    if (cooldown) return;
    // 送信ボタンを押した瞬間の位置（自分のGPS → 位置送信端末の順）
    const sp = pickPosition(Date.now());
    const log = {
      seq: c.count,
      originalSeq: c.count,
      altitude: { value: c.alt, unit: c.unit },
      altitudeFt: c.unit === 'ft' ? c.alt : Math.round(mToFt(c.alt)),
      volumeL: c.vol,
      position: sp
        ? { lat: sp.lat, lon: sp.lon, capturedAt: Timestamp.fromMillis(sp.capturedMs), source: sp.source, accM: sp.accM }
        : null,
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
    setCooldown(true);
    setTimeout(() => setCooldown(false), 1500);
  };

  // 2段階送信：1回目で確定ボタンを出し、3秒以内に確定ボタンを押すと送信
  const guardTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const disarm = () => {
    if (armTimer.current) clearInterval(armTimer.current);
    if (guardTimer.current) clearTimeout(guardTimer.current);
    armTimer.current = null;
    guardTimer.current = null;
    setArmLeft(0);
    setArmReady(false);
  };
  const arm = () => {
    if (cooldown) return;
    disarm();
    let left = ARM_SECONDS;
    setArmLeft(left);
    guardTimer.current = setTimeout(() => setArmReady(true), ARM_GUARD_MS);
    armTimer.current = setInterval(() => {
      left -= 1;
      if (left <= 0) disarm();
      else setArmLeft(left);
    }, 1000);
  };
  const confirmSend = () => {
    if (!armReady) return;
    disarm();
    send();
  };
  useEffect(() => () => disarm(), []);

  // ログのカードを長押しすると修正画面を開く
  const pressStart = (r: LogRow) => {
    if (pressTimer.current) clearTimeout(pressTimer.current);
    if (r.data.voided) return;
    pressTimer.current = setTimeout(() => setEditing(r), LONG_PRESS_MS);
  };
  const pressEnd = () => {
    if (pressTimer.current) clearTimeout(pressTimer.current);
    pressTimer.current = null;
  };
  const actor = { name: deviceName, role: 'air' as const };
  const saveEdit = (alt: number, vol: number) => {
    if (!editing) return;
    editLog(missionId, editing, alt, vol, actor)?.catch((err) => setError(`修正を送れません（${err.code}）`));
    setEditing(null);
  };
  const voidEditing = () => {
    if (!editing) return;
    voidLog(missionId, editing, logs, actor)?.catch((err) => setError(`取消を送れません（${err.code}）`));
    setEditing(null);
  };

  const active = logs.filter((r) => isActive(r.data));
  const sentCount = active.length;
  const totalVol = active.reduce((s, r) => s + (r.data.volumeL ?? 0), 0);
  const pendingCount = active.filter((r) => !r.pending && r.data.status === 'sent').length;
  const confirmedCount = active.filter((r) => r.data.status === 'confirmed').length;
  const partnerAge = ageSeconds(locator?.lastSeenAt, now);

  // GPS推定の散水高度 ＝ GPS高度（平均海面から）− 地表の標高（自分のGPS → 位置送信端末の順）
  const lp = posNow;
  const lpAge = lp ? (now - lp.capturedMs) / 1000 : null;
  let estText = '--';
  let estNote = 'GPSの位置がありません';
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
      <Header title="空中消火ログ" deviceName={deviceName} label={missionLabel(mission)} onEnd={() => setEndAsk('button')}>
        {posNow?.source === 'input' ? (
          <span className="pill pill-teal">散水位置 本機GPS{posNow.accM !== null ? ` ±${posNow.accM}m` : ''}</span>
        ) : posNow?.source === 'locator' ? (
          <span className="pill pill-warn">散水位置 位置端末で代用</span>
        ) : (
          <span className="pill pill-warn">
            散水位置 なし{ownGeoErr?.code === 1 ? '（位置情報が許可されていません）' : ''}
          </span>
        )}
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
              <button type="button" className={`field field-sm pilot-btn ${mission?.pilot ? '' : 'muted'}`} onClick={() => setPilotOpen(true)}>
                {mission?.pilot || '選択…'} ▾
              </button>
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
                    <button
                      type="button"
                      className={`time-value time-btn mono ${d ? '' : 'muted'}`}
                      onClick={() => setTimeKey(k)}
                      aria-label={`${TIME_LABELS[k]}を変更`}
                    >
                      {fmtHM(d)}
                    </button>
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
        </div>

        {armLeft === 0 ? (
          <button type="button" className={`send-btn ${cooldown ? 'is-cooldown' : ''}`} onClick={arm} disabled={cooldown}>
            <span className="send-main">{cooldown ? '送信しました' : 'ログ追加・送信'}</span>
            <span className="send-sub mono">
              #{c.count} · {c.alt}
              {c.unit} · {c.vol}L → 基地PC
            </span>
          </button>
        ) : (
          <div className="send-row">
            <button type="button" className="send-cancel" onClick={disarm}>
              キャンセル
            </button>
            <button type="button" className="send-confirm" onClick={confirmSend} disabled={!armReady}>
              <span className="send-main">送信を確定（{armLeft}）</span>
              <span className="send-sub mono">
                #{c.count} · {c.alt}
                {c.unit} · {c.vol}L
              </span>
            </button>
          </div>
        )}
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
            <span className="small muted">新しい順 · カードを長押しで修正・取消</span>
          </span>
          <span className="row gap-8 small">
            <span className="badge badge-pending">未確認 {pendingCount}</span>
            <span className="badge badge-confirmed">地上確認済 {confirmedCount}</span>
          </span>
        </div>
        <div className="log-list">
          {logs.length === 0 && <div className="empty">まだログはありません。「ログ追加・送信」で記録します。</div>}
          {logs.map((r) => {
            const l = r.data;
            const state = l.voided ? 'voided' : r.pending ? 'sending' : l.status === 'confirmed' ? 'confirmed' : 'pending';
            const pos = l.position;
            const rev = lastRevision(l);
            const orig = originalSeqOf(l);
            return (
              <div
                key={r.id}
                className={`log-card is-${state}`}
                onPointerDown={() => pressStart(r)}
                onPointerUp={pressEnd}
                onPointerLeave={pressEnd}
                onPointerCancel={pressEnd}
                onContextMenu={(e) => e.preventDefault()}
              >
                <span className="log-n mono">
                  #{l.seq}
                  {orig !== l.seq && <span className="log-orig">元#{orig}</span>}
                </span>
                <span className="log-cell">
                  <span className="log-label">送信時刻</span>
                  <span className="log-val mono">{fmtHMS(toDate(l.sentAt))}</span>
                  <span className="log-pos mono">{pos ? fmtLatLon(pos.lat, pos.lon) : '位置なし'}</span>
                </span>
                <span className="log-cell">
                  <span className="log-label">高度</span>
                  <span className="log-val mono">
                    {l.altitude.value} {l.altitude.unit}
                  </span>
                </span>
                <span className="log-cell">
                  <span className="log-label">散水量</span>
                  <span className="log-val mono">{l.volumeL.toLocaleString()} L</span>
                </span>
                <span className="log-badge">
                  {state === 'voided' && (
                    <>
                      <b>取消</b>
                      <span className="tiny">{rev ? `${rev.by} · ${fmtHMS(toDate(rev.at))}` : ''}</span>
                    </>
                  )}
                  {state === 'confirmed' && (
                    <>
                      <b>✓ 地上確認済</b>
                      <span className="tiny mono">
                        {fmtHMS(toDate(l.confirmedAt))} {l.confirmedBy ?? ''}
                      </span>
                    </>
                  )}
                  {state === 'pending' && (
                    <>
                      <b>地上未確認</b>
                      <span className="tiny">{rev ? '修正済・確認待ち' : '送信済・確認待ち'}</span>
                    </>
                  )}
                  {state === 'sending' && (
                    <>
                      <b>送信中…</b>
                      <span className="tiny">電波回復で自動送信</span>
                    </>
                  )}
                </span>
                {rev && rev.kind === 'edit' && (
                  <span className="log-note">
                    {rev.role === 'base' ? '地上で修正' : '修正あり'}：{rev.note}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {endAsk && (
        <ConfirmDialog
          title="出動を終了しますか？"
          okLabel="出動を終了する"
          cancelLabel={endAsk === 'landed' ? 'まだ終了しない' : 'キャンセル'}
          onOk={finishMission}
          onCancel={() => setEndAsk(null)}
        >
          {endAsk === 'landed' && <p>空港着陸時間が入力されました。</p>}
          <p>終了すると、2台のiPadと基地PCが待機中に戻ります。記録は基地PCの「過去の出動」から見られます。</p>
          {pendingCount > 0 && <p className="warn-text">地上未確認のログが {pendingCount} 件あります。終了後も基地PCで確認できます。</p>}
        </ConfirmDialog>
      )}
      {pilotOpen && (
        <PilotDialog
          names={pilots}
          current={mission?.pilot ?? ''}
          onPick={(name) => {
            saveInfo('pilot', name);
            setPilotOpen(false);
          }}
          onAdd={addPilot}
          onRemove={removePilot}
          onClose={() => setPilotOpen(false)}
        />
      )}
      {timeKey && (
        <TimeDialog
          label={TIME_LABELS[timeKey]}
          value={toDate(mission?.times?.[timeKey] ?? null)}
          onSave={(d) => {
            setTime(timeKey, d);
            setTimeKey(null);
          }}
          onClose={() => setTimeKey(null)}
        />
      )}
      {editing && (
        <EditLogDialog row={editing} onSave={saveEdit} onVoid={voidEditing} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}
