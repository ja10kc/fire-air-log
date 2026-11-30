import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { AIR_APP_URL } from '@fal/shared';

/** iPad アプリ（散水入力・位置送信）の接続用QRコードと、ホーム画面への追加の案内 */
export default function QrDialog({ onClose }: { onClose: () => void }) {
  const [img, setImg] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    QRCode.toDataURL(AIR_APP_URL, { width: 360, margin: 2, errorCorrectionLevel: 'M' })
      .then(setImg)
      .catch(() => setError('QRコードを作れませんでした'));
  }, []);

  return (
    <div className="modal-back" role="dialog" aria-modal="true" aria-label="iPad接続用QRコード" onClick={onClose}>
      <div className="modal qr-modal" onClick={(e) => e.stopPropagation()}>
        <div className="row between">
          <b className="modal-title">iPad接続用QRコード</b>
          <button type="button" className="btn" onClick={onClose}>
            閉じる
          </button>
        </div>
        <div className="qr-body">
          <div className="qr-box">
            {img ? <img src={img} width={300} height={300} alt={`iPadアプリのURL：${AIR_APP_URL}`} /> : <span className="muted">{error || '作成中…'}</span>}
            <span className="mono tiny qr-url">{AIR_APP_URL}</span>
          </div>
          <ol className="qr-steps">
            <li>iPadの<b>カメラ</b>でこのQRコードを読み取り、表示されたリンクを押してSafariで開きます。</li>
            <li>
              <b>必ずホーム画面に追加してください。</b>Safariの共有ボタン（□に↑）→「ホーム画面に追加」→「追加」。
            </li>
            <li>以降は、ホーム画面の「消火ログ」アイコンから起動します。Safariのタブのまま使うと、ログインや入力内容が別扱いになり、画面を閉じると止まります。</li>
            <li>端末用のアカウントでログインし、最初の1回だけ役割（散水入力／位置送信）を選びます。出動は自動で合わせるので、選ぶ必要はありません。</li>
          </ol>
        </div>
      </div>
    </div>
  );
}
