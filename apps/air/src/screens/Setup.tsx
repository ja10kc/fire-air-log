import { useEffect, useState } from 'react';
import { signOut } from 'firebase/auth';
import { collection, doc, onSnapshot, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { auth, db, fmtDate, fmtHM, getDeviceId, makeJoinCode, toDate, type Mission } from '@fal/shared';
import type { Session } from '../App';

interface Props {
  deviceName: string;
  onStart: (s: Session) => void;
}

interface MissionRow {
  id: string;
  data: Mission;
}

export default function Setup({ deviceName, onStart }: Props) {
  const [missions, setMissions] = useState<MissionRow[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [aircraft, setAircraft] = useState('');
  const [error, setError] = useState('');

  // 活動中の出動を一覧表示（並べ替えは端末側で行い、複合インデックスを不要にする）
  useEffect(() => {
    const q = query(collection(db, 'missions'), where('status', '==', 'active'));
    return onSnapshot(
      q,
      (snap) => {
        const rows = snap.docs.map((d) => ({ id: d.id, data: d.data() as Mission }));
        // 作成直後でサーバー時刻が未確定のものは「今」として先頭に並べる
        const t = (m: Mission) => toDate(m.createdAt)?.getTime() ?? Date.now();
        rows.sort((a, b) => t(b.data) - t(a.data));
        setMissions(rows);
      },
      (err) => setError(`出動一覧を読み込めません（${err.code}）`),
    );
  }, []);

  const createMission = () => {
    const ref = doc(collection(db, 'missions'));
    const data = {
      joinCode: makeJoinCode(),
      aircraft: aircraft.trim(),
      pilot: '',
      site: '',
      times: { takeoff: null, arrive: null, depart: null, land: null },
      status: 'active',
      createdAt: serverTimestamp(),
      createdBy: getDeviceId(),
    };
    // 通信断でも端末内に保存され、回復後に送信されるため待たない
    setDoc(ref, data).catch((err) => setError(`出動を作成できません（${err.code}）`));
    setSelected(ref.id);
  };

  const current = missions.find((m) => m.id === selected);

  return (
    <div className="screen">
      <header className="app-header">
        <span className="app-title">空中消火ログ</span>
        <span className="row gap-10 small muted">
          この端末：<span className="mono">{deviceName}</span>
          <button type="button" className="btn-small" onClick={() => signOut(auth)}>
            ログアウト
          </button>
        </span>
      </header>

      <div className="setup-body">
        <h1 className="h1">出動を開始</h1>

        <section className="panel col gap-12">
          <div className="step">
            <span className="step-no">1</span>出動を選ぶ（2台とも同じ出動を選びます）
          </div>
          {missions.length === 0 && <p className="muted">活動中の出動はありません。下で新しく作成してください。</p>}
          <div className="col gap-8">
            {missions.map((m) => (
              <button
                key={m.id}
                type="button"
                className={`mission-row ${selected === m.id ? 'is-selected' : ''}`}
                onClick={() => setSelected(m.id)}
                aria-pressed={selected === m.id}
              >
                <span className="mono mission-code">{m.data.joinCode}</span>
                <span className="col">
                  <span>{m.data.site || '（現場名 未入力）'}</span>
                  <span className="small muted">
                    {m.data.aircraft || '機体番号 未入力'} · 作成 {fmtDate(toDate(m.data.createdAt))} {fmtHM(toDate(m.data.createdAt))}
                  </span>
                </span>
              </button>
            ))}
          </div>
          <div className="row gap-8">
            <label className="col gap-4 grow small">
              機体番号（新規作成時）
              <input className="field" value={aircraft} onChange={(e) => setAircraft(e.target.value)} placeholder="例：JA○○○○" />
            </label>
            <button type="button" className="btn-big btn-secondary" onClick={createMission}>
              新しい出動を作成
            </button>
          </div>
          {error && <p className="warn-text">{error}</p>}
        </section>

        <section className="col gap-12">
          <div className="step">
            <span className="step-no">2</span>この端末の役割を選ぶ
            {current && (
              <span className="pill">
                出動 <span className="mono">{current.data.joinCode}</span>
              </span>
            )}
          </div>
          <button
            type="button"
            className="role-card role-input"
            disabled={!selected}
            onClick={() => selected && onStart({ missionId: selected, role: 'input' })}
          >
            <span className="role-name">散水入力端末</span>
            <span className="role-desc">基本情報・散水回数・高度・散水量を入力して基地PCへ送信。地上確認の結果を表示。</span>
          </button>
          <button
            type="button"
            className="role-card role-locator"
            disabled={!selected}
            onClick={() => selected && onStart({ missionId: selected, role: 'locator' })}
          >
            <span className="role-name">位置送信端末</span>
            <span className="role-desc">GPS位置を自動で送り続ける専用端末。画面を開いたまま固定。セルラー（GPS内蔵）モデル必須。</span>
          </button>
          {!selected && <p className="muted small">先に手順1で出動を選んでください。</p>}
        </section>

        <p className="note">
          運用前チェック：ホーム画面のアイコンから起動 · 自動ロック「なし」 · アクセスガイド ON。選んだ出動と役割は端末内に保存され、画面を切り替えたり再起動したりしても同じ画面で再開します。
        </p>
      </div>
    </div>
  );
}
