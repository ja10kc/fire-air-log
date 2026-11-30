import { signOut } from 'firebase/auth';
import { auth } from '@fal/shared';
import type { AirRole } from '../App';

interface Props {
  deviceName: string;
  onPick: (role: AirRole) => void;
}

/** この端末の役割を選ぶ（最初の1回だけ。以後は聞かない） */
export default function Setup({ deviceName, onPick }: Props) {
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
        <h1 className="h1">この端末の役割を選んでください</h1>
        <p className="muted">最初の1回だけ選びます。以後は起動すると自動でこの役割の画面になります。</p>

        <button type="button" className="role-card role-input" onClick={() => onPick('input')}>
          <span className="role-name">散水入力端末</span>
          <span className="role-desc">出動の開始・終了、基本情報・散水回数・高度・散水量を入力して基地PCへ送信。地上確認の結果を表示。</span>
        </button>
        <button type="button" className="role-card role-locator" onClick={() => onPick('locator')}>
          <span className="role-name">位置送信端末</span>
          <span className="role-desc">出動中は自動でGPS位置を送り続ける専用端末。画面を開いたまま固定。セルラー（GPS内蔵）モデル必須。</span>
        </button>

        <p className="note">
          運用前チェック：ホーム画面のアイコンから起動 · 自動ロック「なし」 · アクセスガイド ON。役割は待機中の画面の「役割を変更」でいつでも選び直せます。
        </p>
      </div>
    </div>
  );
}
