import { useEffect, useRef, useState } from 'react';
import { signOut } from 'firebase/auth';
import { auth, startMission, useWakeLock } from '@fal/shared';
import type { AirRole } from '../App';
import { useOnline } from '../components/Header';

interface Props {
  role: AirRole;
  deviceName: string;
  onChangeRole: () => void;
}

const ARM_SECONDS = 3;
const ARM_GUARD_MS = 400;

/** 待機中の画面。散水入力端末は2段階で出動を開始する。位置送信端末は出動の開始を待つ */
export default function Standby({ role, deviceName, onChangeRole }: Props) {
  const online = useOnline();
  // 位置送信端末は、出動が始まったらすぐ送信できるよう画面を点けたままにする
  useWakeLock(role === 'locator');
  const [armLeft, setArmLeft] = useState(0);
  const [armReady, setArmReady] = useState(false);
  const [starting, setStarting] = useState(false);
  const timers = useRef<{ iv?: ReturnType<typeof setInterval>; to?: ReturnType<typeof setTimeout> }>({});

  const disarm = () => {
    clearInterval(timers.current.iv);
    clearTimeout(timers.current.to);
    setArmLeft(0);
    setArmReady(false);
  };
  useEffect(() => () => disarm(), []);

  const arm = () => {
    disarm();
    let left = ARM_SECONDS;
    setArmLeft(left);
    timers.current.to = setTimeout(() => setArmReady(true), ARM_GUARD_MS);
    timers.current.iv = setInterval(() => {
      left -= 1;
      if (left <= 0) disarm();
      else setArmLeft(left);
    }, 1000);
  };
  const confirm = async () => {
    if (!armReady) return;
    disarm();
    setStarting(true);
    await startMission(deviceName);
    // 出動が始まると、アプリ全体が自動で出動中の画面に切り替わる
  };

  return (
    <div className="screen">
      <header className="app-header">
        <div className="row gap-10">
          <span className="app-title">{role === 'input' ? '散水入力端末' : '位置送信端末'}</span>
          <span className="muted mono">{deviceName}</span>
        </div>
        <span className="row gap-8 small">
          <span className="row gap-6">
            <span className={`dot ${online ? 'dot-ok' : 'dot-warn'}`} aria-hidden="true" />
            {online ? '4G' : '圏外'}
          </span>
          <button type="button" className="btn-small" onClick={onChangeRole}>
            役割を変更
          </button>
          <button type="button" className="btn-small" onClick={() => signOut(auth)}>
            ログアウト
          </button>
        </span>
      </header>

      <div className="standby-body">
        <div className="standby-state">
          <span className="standby-dot" aria-hidden="true" />
          <span className="standby-title">待機中</span>
          <span className="standby-sub">出動していません</span>
        </div>

        {role === 'input' ? (
          <>
            {starting ? (
              <div className="standby-note">出動を開始しています…</div>
            ) : armLeft === 0 ? (
              <button type="button" className="start-btn" onClick={arm}>
                出動開始
              </button>
            ) : (
              <div className="send-row start-row">
                <button type="button" className="send-cancel" onClick={disarm}>
                  キャンセル
                </button>
                <button type="button" className="send-confirm" onClick={confirm} disabled={!armReady}>
                  <span className="send-main">出動開始を確定（{armLeft}）</span>
                </button>
              </div>
            )}
            <p className="standby-note">
              「出動開始」→「出動開始を確定」の2回押しで始まります。位置送信端末と基地PCは自動で出動中に切り替わります。基地PCから開始することもできます。
            </p>
          </>
        ) : (
          <p className="standby-note">
            出動が始まると、自動で位置の送信を始めます。待機中は位置を送りません。
            <br />
            この画面を開いたまま（ホーム画面に戻さず）にしてください。
          </p>
        )}
      </div>
    </div>
  );
}
