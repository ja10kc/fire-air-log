import { useEffect, useRef, useState } from 'react';
import { signOut } from 'firebase/auth';
import { auth as fbAuth, fmtHMS, Login, NotRegistered, useAuthState, useCurrentMission, useNow } from '@fal/shared';
import Monitor from './Monitor';
import { HistoryPage } from './HistoryList';
import ConfirmModal from './components/ConfirmModal';
import { useKeepAwake } from './keepAwake';

type View = { kind: 'live' } | { kind: 'history'; missionId: string | null };

/**
 * モニター用iPad（基地PCと同じ画面を見るだけ）。
 * 確認・修正・出動の開始と終了・警告音はなし。過去の出動は見られる。
 */
export default function ViewerApp() {
  const auth = useAuthState();
  const current = useCurrentMission(auth.member ? auth.user?.uid : null);
  const [view, setView] = useState<View>({ kind: 'live' });
  const ok = !!auth.member && (auth.member.role === 'monitor' || auth.member.role === 'base');
  // 置きっぱなしで使うので、画面が消えないようにする
  useKeepAwake(ok);

  // 新しい出動が始まったら、過去の出動を見ていても出動中の画面に切り替える
  const prevMissionId = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (current.loading) return;
    const prev = prevMissionId.current;
    prevMissionId.current = current.missionId;
    if (prev === undefined) return;
    if (current.missionId && current.missionId !== prev) setView({ kind: 'live' });
  }, [current.loading, current.missionId]);

  if (auth.loading) return <div className="splash">読み込み中…</div>;
  if (!auth.user) return <Login title="空中消火 モニター（見るだけ）" />;
  if (!auth.member)
    return (
      <NotRegistered
        uid={auth.user.uid}
        detail="このアカウントは members 台帳に登録されていません。Firebase コンソールで members に登録してください（role は monitor）。"
      />
    );
  if (!ok)
    return (
      <NotRegistered
        uid={auth.user.uid}
        detail="このアカウントはモニターには使えません。モニター用のアカウント（role が monitor）でログインしてください。"
      />
    );

  const name = auth.member.name || 'モニター';
  const toHistory = (missionId: string | null = null) => setView({ kind: 'history', missionId });
  const toLive = () => setView({ kind: 'live' });

  if (view.kind === 'history') {
    if (view.missionId && view.missionId !== current.missionId)
      return <Monitor key={view.missionId} operatorDevice={name} missionId={view.missionId} live={false} readOnly onHistory={() => toHistory()} />;
    if (view.missionId) return <Monitor key={view.missionId} operatorDevice={name} missionId={view.missionId} live readOnly onHistory={() => toHistory()} />;
    return <HistoryPage by={name} readOnly onBack={toLive} onPick={(id) => toHistory(id)} />;
  }

  if (current.loading) return <div className="splash">読み込み中…</div>;
  if (!current.missionId) return <ViewerStandby onHistory={() => toHistory()} />;
  return <Monitor key={current.missionId} operatorDevice={name} missionId={current.missionId} live readOnly onHistory={() => toHistory()} />;
}

/** 待機中（出動していないとき）の画面 */
function ViewerStandby({ onHistory }: { onHistory: () => void }) {
  const now = useNow(1000);
  const [ask, setAsk] = useState(false);
  return (
    <div className="page">
      <header className="topbar">
        <div className="row gap-16 wrap">
          <span className="brand">空中消火 モニター</span>
          <span className="pill pill-gray">待機中</span>
        </div>
        <div className="row gap-10 wrap small">
          <span className="clock mono">{fmtHMS(new Date(now))}</span>
          <button type="button" className="btn-nav" onClick={onHistory}>
            過去の出動
          </button>
        </div>
      </header>
      <main className="viewer-standby">
        <div className="viewer-standby-box">
          <b>待機中</b>
          <span>出動が始まると、自動で出動中の画面に切り替わります。</span>
        </div>
        <button type="button" className="btn-small btn-quiet" onClick={() => setAsk(true)}>
          ログアウト
        </button>
      </main>
      {ask && (
        <ConfirmModal
          title="ログアウトしますか？"
          okLabel="ログアウトする"
          danger
          onOk={() => {
            setAsk(false);
            signOut(fbAuth);
          }}
          onCancel={() => setAsk(false)}
        >
          <p>次に使うときに、メールアドレスとパスワードの入力が必要になります。</p>
        </ConfirmModal>
      )}
    </div>
  );
}
