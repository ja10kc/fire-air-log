import { useEffect, useRef, useState } from 'react';
import { Login, NotRegistered, useAuthState, useCurrentMission } from '@fal/shared';
import StartScreen from './StartScreen';
import Monitor from './Monitor';
import BaseStandby from './BaseStandby';
import { HistoryPage } from './HistoryList';
import { focusMain, inTauri, openFireWindow } from './launch';

type View = { kind: 'start' } | { kind: 'fire' } | { kind: 'history'; missionId: string | null };

/** 空中消火の別ウインドウとして開かれたか（exe がウインドウを作るときに目印を付ける） */
const isFireWindow =
  (window as unknown as { __FAL_WINDOW__?: string }).__FAL_WINDOW__ === 'fire' || window.location.hash === '#fire';

export default function App() {
  const auth = useAuthState();
  // ログインと台帳の確認が済んでから、今の出動の監視を始める
  const current = useCurrentMission(auth.member ? auth.user?.uid : null);
  const [view, setView] = useState<View>(isFireWindow ? { kind: 'fire' } : { kind: 'start' });

  // 新しい出動が始まったら（iPadから開始した場合も）、過去の出動の一覧や閲覧画面を見ていても
  // 出動中の画面に切り替える。メインメニューにいるときはそのまま（空中消火ボタンに「出動中」と出る）
  const prevMissionId = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (current.loading) return;
    const prev = prevMissionId.current;
    prevMissionId.current = current.missionId;
    if (prev === undefined) return; // 起動直後の読み込みでは切り替えない
    if (current.missionId && current.missionId !== prev) {
      setView((v) => (v.kind === 'history' ? { kind: 'fire' } : v));
    }
  }, [current.loading, current.missionId]);

  if (auth.loading) return <div className="splash">読み込み中…</div>;
  if (!auth.user) return <Login title="運航支援システム（基地PC）" />;
  if (!auth.member)
    return (
      <NotRegistered
        uid={auth.user.uid}
        detail="このアカウントは members 台帳に登録されていません。Firebase コンソールで members に登録してください。"
      />
    );
  if (auth.member.role !== 'base')
    return (
      <NotRegistered
        uid={auth.user.uid}
        detail="このアカウントは機上iPad用です。基地PCでは、基地用（role が base）のアカウントでログインしてください。"
      />
    );

  const name = auth.member.name;
  // 空中消火のウインドウでは、メインメニューのウインドウを前面に出す（空中消火のウインドウは残す）
  const toMenu = () => (isFireWindow ? focusMain() : setView({ kind: 'start' }));
  const toHistory = (missionId: string | null = null) => setView({ kind: 'history', missionId });

  if (view.kind === 'start')
    return (
      <StartScreen
        current={current}
        // exe の中では別のウインドウで開く（ブラウザで試すときは同じ画面で切り替える）
        onOpenFire={inTauri() ? openFireWindow : async () => setView({ kind: 'fire' })}
      />
    );

  if (view.kind === 'history') {
    // 過去の出動：一覧 → 選ぶと閲覧画面
    if (view.missionId && view.missionId !== current.missionId) {
      return (
        <Monitor
          key={view.missionId}
          operatorDevice={name}
          missionId={view.missionId}
          live={false}
          onMenu={toMenu}
          onHistory={() => toHistory()}
        />
      );
    }
    if (view.missionId) return <Monitor key={view.missionId} operatorDevice={name} missionId={view.missionId} live onMenu={toMenu} onHistory={() => toHistory()} />;
    return <HistoryPage by={name} onMenu={toMenu} onBack={() => setView({ kind: 'fire' })} onPick={(id) => toHistory(id)} />;
  }

  // 空中消火：出動中なら監視画面、待機中なら待機画面
  if (current.loading) return <div className="splash">読み込み中…</div>;
  if (!current.missionId) return <BaseStandby operatorDevice={name} onMenu={toMenu} onPickHistory={(id) => toHistory(id)} />;
  return (
    <Monitor key={current.missionId} operatorDevice={name} missionId={current.missionId} live onMenu={toMenu} onHistory={() => toHistory()} />
  );
}
