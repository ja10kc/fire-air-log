import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { AIR_APP_URL, MONITOR_URL } from '@fal/shared';

type Kind = 'air' | 'monitor';

const INFO: Record<Kind, { title: string; url: string; app: string; steps: string[] }> = {
  air: {
    title: 'iPad接続用QRコード（散水入力・位置送信）',
    url: AIR_APP_URL,
    app: '消火ログ',
    steps: [
      '端末用のアカウントでログインし、最初の1回だけ役割（散水入力／位置送信）を選びます。出動は自動で合わせるので、選ぶ必要はありません。',
    ],
  },
  monitor: {
    title: 'モニター用iPadのQRコード（見るだけ）',
    url: MONITOR_URL,
    app: '基地モニター',
    steps: [
      'モニター用のアカウント（role が monitor）でログインします。基地PCと同じ画面が表示され、出動の開始・終了に合わせて自動で切り替わります。',
      '「設定」→「画面表示と明るさ」→「自動ロック」を「なし」にしておくと、画面が消えません。',
    ],
  },
};

/** iPad の接続用QRコードと、ホーム画面への追加の案内 */
export default function QrDialog({ onClose, kind = 'air' }: { onClose: () => void; kind?: Kind }) {
  const info = INFO[kind];
  const [img, setImg] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    QRCode.toDataURL(info.url, { width: 360, margin: 2, errorCorrectionLevel: 'M' })
      .then(setImg)
      .catch(() => setError('QRコードを作れませんでした'));
  }, [info.url]);

  return (
    <div className="modal-back" role="dialog" aria-modal="true" aria-label={info.title} onClick={onClose}>
      <div className="modal qr-modal" onClick={(e) => e.stopPropagation()}>
        <div className="row between">
          <b className="modal-title">{info.title}</b>
          <button type="button" className="btn" onClick={onClose}>
            閉じる
          </button>
        </div>
        <div className="qr-body">
          <div className="qr-box">
            {img ? <img src={img} width={300} height={300} alt={`URL：${info.url}`} /> : <span className="muted">{error || '作成中…'}</span>}
            <span className="mono tiny qr-url">{info.url}</span>
          </div>
          <ol className="qr-steps">
            <li>iPadの<b>カメラ</b>でこのQRコードを読み取り、表示されたリンクを押してSafariで開きます。</li>
            <li>
              <b>必ずホーム画面に追加してください。</b>Safariの共有ボタン（□に↑）→「ホーム画面に追加」→「追加」。
            </li>
            <li>以降は、ホーム画面の「{info.app}」アイコンから起動します。Safariのタブのまま使うと、ログインが別扱いになります。</li>
            {info.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </div>
      </div>
    </div>
  );
}
