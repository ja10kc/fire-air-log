import { useRegisterSW } from 'virtual:pwa-register/react';

/** 新しい版が公開されたときだけ表示。押したときにだけ更新する */
export default function UpdateBanner() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW();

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
