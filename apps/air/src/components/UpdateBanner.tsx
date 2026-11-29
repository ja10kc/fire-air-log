import { useRegisterSW } from 'virtual:pwa-register/react';

/** 新しい版を確認する間隔（ミリ秒） */
const CHECK_INTERVAL_MS = 15 * 60 * 1000;

/**
 * 新しい版が公開されたときだけ表示し、押したときにだけ更新する。
 * iPad のホーム画面アプリは自動では新しい版を確認しにいかないことがあるため、
 * 起動時・画面復帰時・15分ごとに自分から確認する。
 */
export default function UpdateBanner() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      const check = () => {
        if (navigator.onLine) registration.update().catch(() => {});
      };
      check();
      setInterval(check, CHECK_INTERVAL_MS);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') check();
      });
    },
  });

  if (!needRefresh) return null;
  return (
    <div className="update-banner" role="status">
      <span>新しい版があります。出動が終わってから更新してください。</span>
      <button type="button" className="btn-small" onClick={() => setNeedRefresh(false)}>
        あとで
      </button>
      <button type="button" className="btn-small btn-primary" onClick={() => updateServiceWorker(true)}>
        今すぐ更新
      </button>
    </div>
  );
}
