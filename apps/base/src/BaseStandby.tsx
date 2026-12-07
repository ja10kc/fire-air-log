import { useEffect, useRef, useState } from 'react';
import { fmtHMS, startMission, useNow } from '@fal/shared';
import HistoryList from './HistoryList';
import QrDialog from './components/QrDialog';

interface Props {
  operatorDevice: string;
  onMenu: () => void;
  onPickHistory: (missionId: string) => void;
}

/** 空中消火：待機中の画面（出動開始と過去の出動の一覧） */
export default function BaseStandby({ operatorDevice, onMenu, onPickHistory }: Props) {
  const now = useNow(1000);
  const [armed, setArmed] = useState(false);
  const [starting, setStarting] = useState(false);
  const [qrOpen, setQrOpen] = useState<null | 'air' | 'monitor'>(null);
  const [error, setError] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stuckTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
    if (stuckTimer.current) clearTimeout(stuckTimer.current);
  }, []);

  // 出動開始は2回押し（1回目で「出動開始を確定」に変わり、5秒で元に戻る）
  const press = async () => {
    if (!armed) {
      setArmed(true);
      timer.current = setTimeout(() => setArmed(false), 5000);
      return;
    }
    if (timer.current) clearTimeout(timer.current);
    setArmed(false);
    setError('');
    setStarting(true);
    // 15秒たっても切り替わらなければ、ボタンに戻す
    if (stuckTimer.current) clearTimeout(stuckTimer.current);
    stuckTimer.current = setTimeout(() => {
      setStarting(false);
      setError('出動中に切り替わりませんでした。通信を確認して、もう一度押してください。');
    }, 15_000);
    try {
      await startMission(operatorDevice);
      // 出動が始まると、自動で出動中の画面に切り替わる
    } catch (err) {
      if (stuckTimer.current) clearTimeout(stuckTimer.current);
      setStarting(false);
      setError(`出動を開始できません（${(err as { code?: string; message?: string }).code ?? (err as Error).message}）`);
    }
  };

  return (
    <div className="page">
      <header className="topbar">
        <div className="row gap-16 wrap">
          <button type="button" className="btn-nav btn-menu" onClick={onMenu}>
            ≡ メニューに戻る
          </button>
          <span className="brand">空中消火</span>
          <span className="pill pill-gray">待機中</span>
        </div>
        <div className="row gap-10 wrap small">
          <button type="button" className="btn-small" onClick={() => setQrOpen('air')}>
            iPad接続用QR
          </button>
          <button type="button" className="btn-small" onClick={() => setQrOpen('monitor')}>
            モニター用QR
          </button>
          <span className="clock mono">{fmtHMS(new Date(now))}</span>
        </div>
      </header>

      <main className="standby-main">
        <section className="standby-box">
          <span className="standby-title">待機中</span>
          <span className="muted">出動していません。散水入力iPadか、ここから出動を開始できます。</span>
          <button type="button" className={`start-mission ${armed ? 'is-armed' : ''}`} onClick={press} disabled={starting}>
            {starting ? '出動を開始しています…' : armed ? 'もう一度押して出動開始を確定' : '出動開始'}
          </button>
          {error && (
            <span className="error-bar" role="alert">
              {error}
            </span>
          )}
          <span className="small muted">2台のiPadは自動で出動中に切り替わり、位置送信端末は位置の送信を始めます。</span>
        </section>
        <HistoryList by={operatorDevice} onPick={onPickHistory} />
      </main>

      {qrOpen && <QrDialog kind={qrOpen} onClose={() => setQrOpen(null)} />}
    </div>
  );
}
