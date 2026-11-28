import { useEffect, useMemo, useRef, useState } from 'react';
import { signOut } from 'firebase/auth';
import { collection, doc, onSnapshot, orderBy, query, serverTimestamp, Timestamp, updateDoc, where } from 'firebase/firestore';
import {
  ageSeconds,
  auth,
  db,
  fmtHM,
  fmtHMS,
  fmtLatLon,
  toDate,
  useHeartbeat,
  useNow,
  usePersistedState,
  useWakeLock,
  type Device,
  type Log,
  type Mission,
  type Position,
} from '@fal/shared';
import MapView, { type Drop } from './components/MapView';
import { beep } from './beep';
import { downloadCsv } from './csv';

interface Row<T> {
  id: string;
  data: T;
}

const TRACK_HOURS = 2;
const STALE_SEC = 30;

export default function Monitor({ operatorDevice }: { operatorDevice: string }) {
  const now = useNow(1000);
  useWakeLock(true);
  const [missions, setMissions] = useState<Row<Mission>[]>([]);
  const [selectedId, setSelectedId] = usePersistedState<string | null>('fal.base.mission', null);
  const [logs, setLogs] = useState<Row<Log>[]>([]);
  const [devices, setDevices] = useState<Row<Device>[]>([]);
  const [positions, setPositions] = useState<Position[]>([]);
  const [confirmer, setConfirmer] = usePersistedState<string>('fal.base.confirmer', '当直');
  const [error, setError] = useState('');
  const seenLogIds = useRef<Set<string> | null>(null);

  // 活動中の出動
  useEffect(
    () =>
      onSnapshot(
        query(collection(db, 'missions'), where('status', '==', 'active')),
        (snap) => {
          const rows = snap.docs.map((d) => ({ id: d.id, data: d.data({ serverTimestamps: 'estimate' }) as Mission }));
          rows.sort((a, b) => (toDate(a.data.createdAt)?.getTime() ?? 0) - (toDate(b.data.createdAt)?.getTime() ?? 0));
          setMissions(rows);
        },
        (err) => setError(`出動一覧を読み込めません（${err.code}）`),
      ),
    [],
  );

  const mission = missions.find((m) => m.id === selectedId) ?? missions[0] ?? null;
  const missionId = mission?.id ?? null;
  useHeartbeat(missionId, 'base', operatorDevice);

  // 選択中の出動のログ・端末・位置履歴
  useEffect(() => {
    setLogs([]);
    setDevices([]);
    setPositions([]);
    seenLogIds.current = null;
    if (!missionId) return;
    const u1 = onSnapshot(
      query(collection(db, 'missions', missionId, 'logs'), orderBy('seq', 'desc')),
      (snap) => {
        const rows = snap.docs.map((d) => ({ id: d.id, data: d.data({ serverTimestamps: 'estimate' }) as Log }));
        // 初回読み込み以降に届いた未確認ログで警告音
        if (seenLogIds.current) {
          const fresh = rows.some((r) => !seenLogIds.current!.has(r.id) && r.data.status === 'sent');
          if (fresh) beep();
        }
        seenLogIds.current = new Set(rows.map((r) => r.id));
        setLogs(rows);
      },
      (err) => setError(`ログを読み込めません（${err.code}）`),
    );
    const u2 = onSnapshot(collection(db, 'missions', missionId, 'devices'), (snap) =>
      setDevices(snap.docs.map((d) => ({ id: d.id, data: d.data({ serverTimestamps: 'estimate' }) as Device }))),
    );
    const since = Timestamp.fromMillis(Date.now() - TRACK_HOURS * 3600_000);
    const u3 = onSnapshot(
      query(collection(db, 'missions', missionId, 'positions'), where('capturedAt', '>=', since), orderBy('capturedAt', 'asc')),
      (snap) => setPositions(snap.docs.map((d) => d.data({ serverTimestamps: 'estimate' }) as Position)),
    );
    return () => {
      u1();
      u2();
      u3();
    };
  }, [missionId]);

  const confirm = (id: string) => {
    if (!missionId) return;
    updateDoc(doc(db, 'missions', missionId, 'logs', id), {
      status: 'confirmed',
      confirmedAt: serverTimestamp(),
      confirmedBy: confirmer.trim() || '基地',
    }).catch((err) => setError(`確認を送れません（${err.code}）`));
  };

  const closeMission = () => {
    if (!mission) return;
    if (!window.confirm(`出動 ${mission.data.joinCode} を「活動終了」にしますか？\n終了すると一覧から消えます（記録は残ります）。`)) return;
    updateDoc(doc(db, 'missions', mission.id), { status: 'closed' }).catch((err) => setError(`終了できません（${err.code}）`));
  };

  const locator = devices
    .filter((d) => d.data.role === 'locator')
    .sort((a, b) => (toDate(b.data.lastSeenAt)?.getTime() ?? 0) - (toDate(a.data.lastSeenAt)?.getTime() ?? 0))[0]?.data;
  const input = devices
    .filter((d) => d.data.role === 'input')
    .sort((a, b) => (toDate(b.data.lastSeenAt)?.getTime() ?? 0) - (toDate(a.data.lastSeenAt)?.getTime() ?? 0))[0]?.data;
  const posAge = ageSeconds(locator?.lastPosition?.receivedAt ?? locator?.lastSeenAt, now);
  const inputAge = ageSeconds(input?.lastSeenAt, now);

  const track = useMemo<[number, number][]>(() => positions.map((p) => [p.lat, p.lon]), [positions]);

  // 座標が付いていないログは、送信時刻に最も近い位置履歴で補う
  const drops = useMemo<Drop[]>(
    () =>
      logs.flatMap((r) => {
        let p: { lat: number; lon: number } | null = r.data.position;
        if (!p && positions.length) {
          const t = toDate(r.data.sentAt)?.getTime() ?? 0;
          let best: Position | null = null;
          let bestDiff = Infinity;
          for (const q of positions) {
            const diff = Math.abs((toDate(q.capturedAt)?.getTime() ?? 0) - t);
            if (diff < bestDiff) {
              bestDiff = diff;
              best = q;
            }
          }
          if (best && bestDiff <= 120_000) p = best;
        }
        return p ? [{ seq: r.data.seq, lat: p.lat, lon: p.lon, confirmed: r.data.status === 'confirmed' }] : [];
      }),
    [logs, positions],
  );

  const pending = logs.filter((r) => r.data.status === 'sent');
  const total = logs.length;
  const totalVol = logs.reduce((s, r) => s + (r.data.volumeL ?? 0), 0);
  const avgAlt = total ? Math.round(logs.reduce((s, r) => s + (r.data.altitudeFt ?? 0), 0) / total) : 0;
  const cur = locator?.lastPosition ?? null;
  const m = mission?.data;

  return (
    <div className="page">
      <header className="topbar">
        <div className="row gap-16 wrap">
          <span className="brand">空中消火 基地モニター</span>
          <div className="row gap-6 wrap" role="tablist" aria-label="活動中の出動">
            {missions.length === 0 && <span className="muted small">活動中の出動はありません（iPadで出動を作成すると表示されます）</span>}
            {missions.map((x) => (
              <button
                key={x.id}
                type="button"
                role="tab"
                aria-selected={x.id === missionId}
                className={`tab ${x.id === missionId ? 'is-active' : ''}`}
                onClick={() => setSelectedId(x.id)}
              >
                出動 <span className="mono">{x.data.joinCode}</span> · {x.data.aircraft || '機体未入力'}
              </button>
            ))}
          </div>
        </div>
        <div className="row gap-10 wrap small">
          <span className={`pill ${inputAge !== null && inputAge <= 60 ? 'pill-blue' : 'pill-warn'}`}>
            散水入力端末 {input ? `${input.name} · ${inputAge !== null && inputAge <= 60 ? '接続中' : `応答なし ${inputAge ?? '-'}秒`}` : '未接続'}
          </span>
          <span className={`pill ${posAge !== null && posAge <= STALE_SEC ? 'pill-teal' : 'pill-warn'}`}>
            位置送信端末 {locator ? (posAge !== null && posAge <= STALE_SEC ? `${posAge}秒前` : `更新なし ${posAge ?? '-'}秒`) : '未接続'}
          </span>
          <span className="clock mono">{fmtHMS(new Date(now))}</span>
          <button type="button" className="btn-small" onClick={() => signOut(auth)}>
            ログアウト
          </button>
        </div>
      </header>

      {m && (
        <div className="infobar">
          <Info label="操縦士" value={m.pilot || '—'} />
          <Info label="場所（現場名）" value={m.site || '—'} />
          <Info label="離陸" value={fmtHM(toDate(m.times?.takeoff))} mono />
          <Info label="現場到着" value={fmtHM(toDate(m.times?.arrive))} mono />
          <Info label="離脱" value={fmtHM(toDate(m.times?.depart))} mono />
          <Info label="空港着陸" value={fmtHM(toDate(m.times?.land))} mono />
        </div>
      )}

      {error && (
        <div className="error-bar" role="alert" onClick={() => setError('')}>
          {error}（クリックで閉じる）
        </div>
      )}

      <main className="main">
        <section className="map-panel" aria-label="機体位置と散水地点">
          <div className="row between wrap gap-8">
            <b>機体位置・散水地点</b>
            <span className="small muted">
              {cur ? `現在位置 ${fmtLatLon(cur.lat, cur.lon)} · ${cur.speedKt ?? '-'} kt · ${cur.headingDeg ?? '-'}°` : '位置情報なし'}
            </span>
          </div>
          <MapView track={track} current={cur ? { lat: cur.lat, lon: cur.lon, headingDeg: cur.headingDeg } : null} drops={drops} />
          <div className="row gap-14 small muted wrap">
            <span className="row gap-6"><span className="legend legend-ok" />確認済</span>
            <span className="row gap-6"><span className="legend legend-pending" />未確認</span>
            <span className="row gap-6"><span className="legend-line" />飛行経路（直近{TRACK_HOURS}時間）</span>
          </div>
        </section>

        <section className="side" aria-label="散水ログと確認">
          {pending.length > 0 && (
            <div className="alert" role="alert">
              <b>未確認ログ {pending.length} 件</b>
              <span>内容を確認し「確認」を押してください</span>
            </div>
          )}
          <div className="stats">
            <Stat label="散水回数" value={String(total)} unit="回" />
            <Stat label="累計散水量" value={totalVol.toLocaleString()} unit="L" />
            <Stat label="平均高度" value={String(avgAlt)} unit="ft" />
            <Stat label="確認済" value={String(total - pending.length)} unit={`/ ${total}`} />
          </div>

          <div className="panel col gap-8">
            <div className="row between">
              <b>散水ログ（新しい順）</b>
              <label className="row gap-6 small">
                確認者
                <input className="field-sm" value={confirmer} onChange={(e) => setConfirmer(e.target.value)} />
              </label>
            </div>
            <div className="log-list">
              {logs.length === 0 && <div className="empty">まだログはありません</div>}
              {logs.map((r) => {
                const l = r.data;
                const ok = l.status === 'confirmed';
                return (
                  <div key={r.id} className={`log-row ${ok ? 'is-confirmed' : 'is-pending'}`}>
                    <span className="log-n mono">#{l.seq}</span>
                    <div className="col grow">
                      <span className="mono log-main">
                        {l.altitude.value} {l.altitude.unit} · {l.volumeL.toLocaleString()} L
                      </span>
                      <span className="mono tiny log-sub">
                        {fmtHMS(toDate(l.sentAt))} 送信 · {l.position ? fmtLatLon(l.position.lat, l.position.lon) : '位置は履歴から補完'}
                      </span>
                    </div>
                    {ok ? (
                      <span className="col end small ok-text">
                        <b>確認済</b>
                        <span className="mono tiny">
                          {fmtHMS(toDate(l.confirmedAt))} {l.confirmedBy ?? ''}
                        </span>
                      </span>
                    ) : (
                      <button type="button" className="confirm-btn" onClick={() => confirm(r.id)}>
                        確認
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="row gap-8 wrap">
            <button type="button" className="btn" disabled={!m} onClick={() => m && downloadCsv(m, logs.map((r) => r.data))}>
              CSVで出力
            </button>
            <button type="button" className="btn btn-quiet" disabled={!m} onClick={closeMission}>
              この出動を活動終了にする
            </button>
          </div>
        </section>
      </main>
    </div>
  );
}

function Info({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="info">
      <span className="tiny muted">{label}</span>
      <span className={mono ? 'mono info-val' : 'info-val'}>{value}</span>
    </div>
  );
}

function Stat({ label, value, unit }: { label: string; value: string; unit: string }) {
  return (
    <div className="stat">
      <span className="tiny muted">{label}</span>
      <span className="mono stat-val">
        {value}
        <span className="small muted"> {unit}</span>
      </span>
    </div>
  );
}
