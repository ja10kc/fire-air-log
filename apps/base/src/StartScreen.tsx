import { useEffect, useState } from 'react';
import { signOut } from 'firebase/auth';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { auth, db, missionLabel, useNow, type CurrentMission, type Log } from '@fal/shared';
import { launch, quitApp, type LaunchTarget } from './launch';
import ConfirmModal from './components/ConfirmModal';
import { listen } from '@tauri-apps/api/event';
import { useOnline } from './useOnline';

interface Props {
  current: CurrentMission;
  onOpenFire: () => Promise<void>;
}

const pad = (n: number) => String(n).padStart(2, '0');
const WEEK = ['日', '月', '火', '水', '木', '金', '土'];

/** 基地PCアプリ起動時のスタート画面（ブリーフィング／空中消火／航空気象情報） */
export default function StartScreen({ current, onOpenFire }: Props) {
  const now = new Date(useNow(1000));
  const online = useOnline();
  const [pending, setPending] = useState(0);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [ask, setAsk] = useState<null | 'logout' | 'quit'>(null);

  // メインメニューの × を押したとき：「アプリを閉じますか？」を出す
  useEffect(() => {
    if (!('__TAURI_INTERNALS__' in window)) return;
    let un: (() => void) | null = null;
    let cancelled = false;
    listen('main-close-requested', () => setAsk('quit')).then((f) => {
      if (cancelled) f();
      else un = f;
    });
    return () => {
      cancelled = true;
      un?.();
    };
  }, []);

  // 出動中なら、未確認ログの件数を数える
  useEffect(() => {
    setPending(0);
    if (!current.missionId) return;
    return onSnapshot(query(collection(db, 'missions', current.missionId, 'logs'), where('status', '==', 'sent')), (snap) =>
      setPending(snap.docs.filter((d) => !(d.data() as Log).voided).length),
    );
  }, [current.missionId]);

  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(null), message.error ? 12000 : 4000);
    return () => clearTimeout(t);
  }, [message]);

  const open = async (target: LaunchTarget, name: string) => {
    try {
      await launch(target);
      setMessage({ text: `${name}を開いています…`, error: false });
    } catch (e) {
      setMessage({ text: (e as Error).message, error: true });
    }
  };

  return (
    <div className="start-page">
      <header className="start-top">
        <div className="row gap-14">
          <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#FFB020" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 3c2 3 5 5 5 9a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-8z" />
          </svg>
          <div className="col">
            <span className="start-brand">運航支援システム</span>
            <span className="small muted">基地PC · USB起動</span>
          </div>
        </div>
        <div className="row gap-16 wrap">
          <span className={`pill ${online ? 'pill-ok' : 'pill-warn'}`}>{online ? 'インターネット接続中' : 'インターネット未接続'}</span>
          <div className="col end">
            <span className="mono start-clock">
              {pad(now.getHours())}:{pad(now.getMinutes())}:{pad(now.getSeconds())}
            </span>
            <span className="small muted">
              {now.getFullYear()}年{now.getMonth() + 1}月{now.getDate()}日（{WEEK[now.getDay()]}）
            </span>
          </div>
          <button type="button" className="btn-quit" onClick={() => setAsk('quit')}>
            <span aria-hidden="true">⏻</span> アプリを閉じる
          </button>
        </div>
      </header>

      <main className="start-main">
        <div className="col gap-6">
          <h1 className="start-h1">業務を選んでください</h1>
          <p className="muted">ブリーフィングと航空気象情報は別のウィンドウで開くので、空中消火の画面と並べて使えます。</p>
        </div>

        <div className="start-grid">
          <button type="button" className="start-card card-briefing" onClick={() => open('briefing', 'ブリーフィング')}>
            <span className="card-icon">
              <svg width="46" height="46" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9 4h6l1 2h3v14H5V6h3z" />
                <path d="M9 11h6M9 15h4" />
              </svg>
            </span>
            <span className="card-title">ブリーフィング</span>
            <span className="card-desc">山岳救助の出動前ブリーフィング。救助現場・搬送先・燃料・空域・気象をまとめて確認します。</span>
            <span className="card-foot">ブラウザで開く · USB内 HeliBriefing</span>
          </button>

          <button
            type="button"
            className="start-card card-fire"
            onClick={() => onOpenFire().catch((e) => setMessage({ text: (e as Error).message, error: true }))}
          >
            <span className="card-icon">
              <svg width="46" height="46" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 3c2 3 5 5 5 9a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-8z" />
              </svg>
            </span>
            <span className="card-title">空中消火</span>
            <span className="card-desc">機上iPadからの散水ログの確認、機体位置の地図表示、修正・CSV出力。</span>
            <span className="row gap-8 wrap">
              {current.missionId ? (
                <>
                  <span className="pill pill-active">出動中 · {missionLabel(current.mission)}</span>
                  <span className={`pill ${pending > 0 ? 'pill-alert' : 'pill-gray'}`}>未確認ログ {pending} 件</span>
                </>
              ) : (
                <span className="pill pill-gray">待機中</span>
              )}
            </span>
            <span className="card-foot">このアプリ内で開く · 上部の「メニューに戻る」で戻る</span>
          </button>

          <button type="button" className="start-card card-weather" onClick={() => open('weather', '航空気象情報')}>
            <span className="card-icon">
              <svg width="46" height="46" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M7 18a4 4 0 0 1-.6-8A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9z" />
                <path d="M9 21l1-2M13 21l1-2" />
              </svg>
            </span>
            <span className="card-title">航空気象情報</span>
            <span className="card-desc">METAR／TAFの日本語訳とVFR判定、気象庁の飛行場気象解説情報。</span>
            <span className="card-foot">別ウィンドウで起動 · USB内 METAR</span>
          </button>
        </div>

        {message && (
          <div className={`start-message ${message.error ? 'is-error' : ''}`} role="status" onClick={() => setMessage(null)}>
            {message.text}
          </div>
        )}
      </main>

      <footer className="start-foot">
        <span>開き先は USB 内の launcher.json で変更できます</span>
        <span className="row gap-10">
          <button type="button" className="btn-small btn-quiet" onClick={() => setAsk('logout')}>
            ログアウト
          </button>
        </span>
      </footer>

      {ask === 'logout' && (
        <ConfirmModal title="ログアウトしますか？" okLabel="ログアウトする" danger onOk={() => { setAsk(null); signOut(auth); }} onCancel={() => setAsk(null)}>
          <p>ログアウトすると、次に使うときにメールアドレスとパスワードの入力が必要になります。</p>
          {current.missionId && <p className="warn">出動中です。ログアウトすると、この基地PCではログの受信と確認ができなくなります。</p>}
        </ConfirmModal>
      )}
      {ask === 'quit' && (
        <ConfirmModal
          title="アプリを閉じますか？"
          okLabel="アプリを閉じる"
          danger
          onOk={() => {
            setAsk(null);
            quitApp().catch(() => setMessage({ text: 'アプリを閉じられませんでした。右上の × で閉じてください。', error: true }));
          }}
          onCancel={() => setAsk(null)}
        >
          <p>空中消火のウインドウを開いている場合は、一緒に閉じます。ログイン状態は保存されるので、次回はすぐに使えます。</p>
          {current.missionId && (
            <p className="warn">
              出動中です（{missionLabel(current.mission)}）。閉じている間は、散水ログの受信音が鳴りません。出動は終了されず、iPadからの記録は続きます。
            </p>
          )}
        </ConfirmModal>
      )}
    </div>
  );
}
