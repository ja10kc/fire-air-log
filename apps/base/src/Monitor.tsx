import { useEffect, useMemo, useRef, useState } from 'react';
import { collection, doc, onSnapshot, orderBy, query, serverTimestamp, Timestamp, updateDoc, where } from 'firebase/firestore';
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
import MapView, { type Drop, type Focus } from './components/MapView';
import { audioReady, beep, getVolume, setVolume, unlockAudio, VOLUME_LABEL, type VolumeLevel } from './beep';
import { downloadCsv } from './csv';
import EditDialog from './components/EditDialog';

interface Row<T> {
  id: string;
  data: T;
}

const TRACK_HOURS = 2;
const STALE_SEC = 30;

interface Props {
  operatorDevice: string;
  missionId: string;
  /** true：出動中（リアルタイム監視）、false：過去の出動（閲覧のみ） */
  live: boolean;
  /** 無いときは「メニューに戻る」ボタンを出さない（モニター用iPad） */
  onMenu?: () => void;
  /** true：見るだけ（モニター用iPad）。確認・修正・出動終了・警告音・端末の登録をしない */
  readOnly?: boolean;
  onHistory: () => void;
}

export default function Monitor({ operatorDevice, missionId, live, onMenu, onHistory, readOnly = false }: Props) {
  /** 確認・修正などの操作ができるか（出動中かつ基地PC） */
  const canEdit = live && !readOnly;
  const now = useNow(1000);
  useWakeLock(live);
  const [mission, setMission] = useState<Mission | null>(null);
  const [endArmed, setEndArmed] = useState(false);
  const [logs, setLogs] = useState<Row<Log>[]>([]);
  const [devices, setDevices] = useState<Row<Device>[]>([]);
  const [positions, setPositions] = useState<Position[]>([]);
  const [confirmer, setConfirmer] = usePersistedState<string>('fal.base.confirmer', '当直');
  const [error, setError] = useState('');
  /** 警告音の音量（大・中・小）。この基地PCに保存される */
  const [volume, setVolumeState] = useState<VolumeLevel>(getVolume);
  // iPad は画面に一度触れるまで音が出ない。出せる状態かを見て、出せないときはボタンを表示する
  const [soundOk, setSoundOk] = useState(audioReady);
  useEffect(() => {
    if (!readOnly) return;
    const check = () => setTimeout(() => setSoundOk(audioReady()), 300);
    document.addEventListener('pointerdown', check);
    const iv = setInterval(() => setSoundOk(audioReady()), 5000);
    return () => {
      document.removeEventListener('pointerdown', check);
      clearInterval(iv);
    };
  }, [readOnly]);
  /** 既に見たログと、その修正履歴の件数（新着・機上での修正の検知用） */
  const seenLogs = useRef<Map<string, number> | null>(null);
  const [editing, setEditing] = useState<Row<Log> | null>(null);

  useEffect(
    () =>
      onSnapshot(
        doc(db, 'missions', missionId),
        (snap) => setMission(snap.exists() ? (snap.data({ serverTimestamps: 'estimate' }) as Mission) : null),
        (err) => setError(`出動を読み込めません（${err.code}）`),
      ),
    [missionId],
  );
  useHeartbeat(canEdit ? missionId : null, 'base', operatorDevice);

  // 選択中の出動のログ・端末・位置履歴
  useEffect(() => {
    setLogs([]);
    setDevices([]);
    setPositions([]);
    seenLogs.current = null;
    if (!missionId) return;
    const u1 = onSnapshot(
      // 取消したログは番号が重なることがあるので、送信時刻の新しい順に並べる
      query(collection(db, 'missions', missionId, 'logs'), orderBy('sentAt', 'desc')),
      (snap) => {
        const rows = snap.docs.map((d) => ({ id: d.id, data: d.data({ serverTimestamps: 'estimate' }) as Log }));
        // 初回読み込み以降に、新しいログ、または機上での修正・取消が届いたら警告音
        const seen = seenLogs.current;
        if (seen && live) {
          const alert = rows.some((r) => {
            const revs = r.data.revisions?.length ?? 0;
            if (!seen.has(r.id)) return r.data.status === 'sent';
            return revs > (seen.get(r.id) ?? 0) && lastRevision(r.data)?.role === 'air';
          });
          // モニター用iPadはチャイム（ピンポーン）だけ。基地PCはチャイム＋放水音
          if (alert) beep(readOnly ? 'chime' : 'full');
        }
        seenLogs.current = new Map(rows.map((r) => [r.id, r.data.revisions?.length ?? 0]));
        setLogs(rows);
      },
      (err) => setError(`ログを読み込めません（${err.code}）`),
    );
    const u2 = onSnapshot(collection(db, 'missions', missionId, 'devices'), (snap) =>
      setDevices(snap.docs.map((d) => ({ id: d.id, data: d.data({ serverTimestamps: 'estimate' }) as Device }))),
    );
    // 出動中は直近の航跡、過去の出動は全体の航跡を表示する
    const since = Timestamp.fromMillis(live ? Date.now() - TRACK_HOURS * 3600_000 : 0);
    const u3 = onSnapshot(
      query(collection(db, 'missions', missionId, 'positions'), where('capturedAt', '>=', since), orderBy('capturedAt', 'asc')),
      (snap) => setPositions(snap.docs.map((d) => d.data({ serverTimestamps: 'estimate' }) as Position)),
    );
    return () => {
      u1();
      u2();
      u3();
    };
  }, [missionId, live]);

  const confirm = (id: string) => {
    if (!missionId) return;
    updateDoc(doc(db, 'missions', missionId, 'logs', id), {
      status: 'confirmed',
      confirmedAt: serverTimestamp(),
      confirmedBy: confirmer.trim() || '基地',
    }).catch((err) => setError(`確認を送れません（${err.code}）`));
  };

  const actor = () => ({ name: confirmer.trim() || '基地', role: 'base' as const });
  const saveEdit = (alt: number, vol: number) => {
    if (!missionId || !editing) return;
    editLog(missionId, editing, alt, vol, actor())?.catch((err) => setError(`修正を送れません（${err.code}）`));
    setEditing(null);
  };
  const voidEditing = () => {
    if (!missionId || !editing) return;
    voidLog(missionId, editing, logs, actor())?.catch((err) => setError(`取消を送れません（${err.code}）`));
    setEditing(null);
  };

  // 出動終了は2回押し（1回目で「本当に終了する」に変わり、5秒で元に戻る）
  const endTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressEnd = () => {
    if (!endArmed) {
      setEndArmed(true);
      if (endTimer.current) clearTimeout(endTimer.current);
      endTimer.current = setTimeout(() => setEndArmed(false), 5000);
      return;
    }
    setEndArmed(false);
    endMission(missionId, confirmer.trim() || '基地').catch((err) => setError(`出動を終了できません（${err.code}）`));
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
      logs.filter((r) => isActive(r.data)).flatMap((r) => {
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

  const active = logs.filter((r) => isActive(r.data));
  const pending = active.filter((r) => r.data.status === 'sent');
  const pendingEdited = pending.filter((r) => lastRevision(r.data)?.role === 'air').length;
  const total = active.length;
  const totalVol = active.reduce((s, r) => s + (r.data.volumeL ?? 0), 0);
  const avgAlt = total ? Math.round(active.reduce((s, r) => s + (r.data.altitudeFt ?? 0), 0) / total) : 0;
  // ログ一覧でクリックした散水ポイント（地図の中心に表示する）
  const [focus, setFocus] = useState<Focus | null>(null);
  const focusN = useRef(0);
  const showOnMap = (l: Log) => {
    const d = l.voided ? null : drops.find((x) => x.seq === l.seq);
    const p = d ?? (l.position ? { lat: l.position.lat, lon: l.position.lon } : null);
    if (!p) {
      setError(`#${l.seq} には位置の情報がないため、地図に表示できません`);
      return;
    }
    focusN.current += 1;
    setFocus({ seq: l.seq, lat: p.lat, lon: p.lon, n: focusN.current });
  };

  const cur = locator?.lastPosition ?? null;
  const m = mission;
  const label = missionLabel(m);

  return (
    <div className="page">
      <header className="topbar">
        <div className="row gap-16 wrap">
          {onMenu && (
            <button type="button" className="btn-nav btn-menu" onClick={onMenu}>
              ≡ メニューに戻る
            </button>
          )}
          <span className="brand">{readOnly ? '空中消火 モニター' : '空中消火'}</span>
          <span className={`pill ${live ? 'pill-active' : 'pill-gray'}`}>
            {live ? '出動中' : '過去の出動'} · {label || '読み込み中…'}
          </span>
        </div>
        <div className="row gap-10 wrap small">
          {live && (
            <>
              <span className={`pill ${inputAge !== null && inputAge <= 60 ? 'pill-blue' : 'pill-warn'}`}>
                散水入力端末 {input ? `${input.name} · ${inputAge !== null && inputAge <= 60 ? '接続中' : `応答なし ${inputAge ?? '-'}秒`}` : '未接続'}
              </span>
              <span className={`pill ${posAge !== null && posAge <= STALE_SEC ? 'pill-teal' : 'pill-warn'}`}>
                位置送信端末 {locator ? (posAge !== null && posAge <= STALE_SEC ? `${posAge}秒前` : `更新なし ${posAge ?? '-'}秒`) : '未接続'}
              </span>
            </>
          )}
          {readOnly && live && !soundOk && (
            <button type="button" className="btn-nav btn-sound" onClick={() => unlockAudio().then(setSoundOk)}>
              タップして音を出す
            </button>
          )}
          {live && (
            <div className="vol-ctl" role="group" aria-label="警告音の音量">
              <span className="small muted">警告音</span>
              {(['high', 'mid', 'low'] as VolumeLevel[]).map((v) => (
                <button
                  key={v}
                  type="button"
                  className={`vol-btn ${volume === v ? 'is-on' : ''}`}
                  aria-pressed={volume === v}
                  onClick={() => {
                    setVolume(v);
                    setVolumeState(v);
                    beep(readOnly ? 'chime' : 'full'); // 選んだ大きさで一度鳴らす
                  }}
                >
                  {VOLUME_LABEL[v]}
                </button>
              ))}
              <button type="button" className="vol-btn" onClick={() => beep(readOnly ? 'chime' : 'full')} title="今の音量で試しに鳴らす">
                試聴
              </button>
            </div>
          )}
          <span className="clock mono">{fmtHMS(new Date(now))}</span>
          <button type="button" className="btn-nav" onClick={onHistory}>
            過去の出動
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
          <MapView track={track} current={live && cur ? { lat: cur.lat, lon: cur.lon, headingDeg: cur.headingDeg } : null} drops={drops} focus={focus} />
          <div className="row gap-14 small muted wrap">
            <span className="row gap-6"><span className="legend legend-ok" />確認済</span>
            <span className="row gap-6"><span className="legend legend-pending" />未確認</span>
            <span className="row gap-6"><span className="legend-line" />飛行経路（直近{TRACK_HOURS}時間）</span>
          </div>
        </section>

        <section className="side" aria-label="散水ログと確認">
          {live && pending.length > 0 && (
            <div className="alert" role="alert">
              <b>
                未確認ログ {pending.length} 件{pendingEdited > 0 ? `（うち機上で修正 ${pendingEdited} 件）` : ''}
              </b>
              <span>{readOnly ? '基地PCで確認されると緑に変わります' : '内容を確認し「確認」を押してください'}</span>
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
              {!canEdit && <span className="small muted">{readOnly ? 'モニター（閲覧のみ）' : '過去の出動のため閲覧のみ'}</span>}
              {canEdit && (
                <label className="row gap-6 small">
                  確認者
                  <input className="field-sm" value={confirmer} onChange={(e) => setConfirmer(e.target.value)} />
                </label>
              )}
            </div>
            <div className="log-list">
              {logs.length === 0 && <div className="empty">まだログはありません</div>}
              {logs.map((r) => {
                const l = r.data;
                const ok = l.status === 'confirmed';
                const rev = lastRevision(l);
                const orig = originalSeqOf(l);
                const cls = l.voided ? 'is-voided' : ok ? 'is-confirmed' : 'is-pending';
                const selected = focus?.seq === l.seq && !l.voided;
                return (
                  <div
                    key={r.id}
                    className={`log-row ${cls} is-clickable ${selected ? 'is-selected' : ''}`}
                    title="クリックすると、散水ポイントを地図の中心に表示します"
                    onClick={(e) => {
                      // 「修正」「確認」ボタンを押したときは地図を動かさない
                      if ((e.target as HTMLElement).closest('button')) return;
                      showOnMap(l);
                    }}
                  >
                    <span className="log-n mono">
                      #{l.seq}
                      {orig !== l.seq && <span className="log-orig">元#{orig}</span>}
                    </span>
                    <div className="col grow">
                      <span className="mono log-main">
                        {l.altitude.value} {l.altitude.unit} · {l.volumeL.toLocaleString()} L
                      </span>
                      <span className="mono tiny log-sub">
                        {fmtHMS(toDate(l.sentAt))} 送信 · {l.position ? fmtLatLon(l.position.lat, l.position.lon) : '位置は履歴から補完'}
                      </span>
                      {rev && (
                        <span className={`tiny log-note ${rev.role === 'air' ? 'by-air' : ''}`}>
                          {rev.kind === 'void' ? '取消' : rev.role === 'air' ? '機上で修正' : '地上で修正'}
                          {rev.kind === 'edit' && `：${rev.note}`} · {rev.by} {fmtHMS(toDate(rev.at))}
                        </span>
                      )}
                    </div>
                    {l.voided ? (
                      <span className="col end small muted">
                        <b>取消</b>
                      </span>
                    ) : !canEdit ? (
                      <span className={`col end small ${ok ? 'ok-text' : 'muted'}`}>
                        <b>{ok ? '確認済' : '未確認'}</b>
                        <span className="mono tiny">
                          {ok ? `${fmtHMS(toDate(l.confirmedAt))} ${l.confirmedBy ?? ''}` : ''}
                        </span>
                      </span>
                    ) : (
                      <>
                        <button type="button" className="edit-btn" onClick={() => setEditing(r)}>
                          修正
                        </button>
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
                      </>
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
            {canEdit && (
              <button type="button" className={`btn btn-end ${endArmed ? 'is-armed' : ''}`} onClick={pressEnd}>
                {endArmed ? '本当に出動を終了する' : '出動終了'}
              </button>
            )}
          </div>
        </section>
      </main>

      {editing && <EditDialog row={editing} onSave={saveEdit} onVoid={voidEditing} onClose={() => setEditing(null)} />}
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
