import { useState } from 'react';

/** ホーム画面から起動しているか */
function isStandalone(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
}

/**
 * Safari のタブで開いているときだけ、ホーム画面への追加を案内する。
 * Safari のタブとホーム画面のアプリは保存場所が別なので、運用はホーム画面のアイコンに統一する。
 */
export default function InstallHint() {
  const [hidden, setHidden] = useState(() => isStandalone() || sessionStorage.getItem('fal.installHint') === 'hidden');
  if (hidden) return null;
  return (
    <div className="install-hint" role="note">
      <div className="col gap-4 grow">
        <b>ホーム画面に追加して使ってください</b>
        <span>
          画面の共有ボタン（□に↑）→「ホーム画面に追加」→「追加」を押し、以降はホーム画面の「消火ログ」アイコンから起動します。
          Safariのタブのままだと、ログインや入力内容が別扱いになり、画面を閉じると止まります。
        </span>
      </div>
      <button
        type="button"
        className="btn-small"
        onClick={() => {
          sessionStorage.setItem('fal.installHint', 'hidden');
          setHidden(true);
        }}
      >
        閉じる
      </button>
    </div>
  );
}
