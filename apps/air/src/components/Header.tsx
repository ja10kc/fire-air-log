import { useEffect, useState, type ReactNode } from 'react';

export function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

interface Props {
  title: string;
  deviceName: string;
  joinCode?: string;
  onExit: () => void;
  children?: ReactNode;
}

export default function Header({ title, deviceName, joinCode, onExit, children }: Props) {
  const online = useOnline();
  const exit = () => {
    if (window.confirm('役割選択の画面に戻りますか？（入力中の値と送信済みのログは消えません）')) onExit();
  };
  return (
    <header className="app-header">
      <div className="row gap-10">
        <span className="app-title">{title}</span>
        <span className="muted mono">{deviceName}</span>
      </div>
      <div className="row gap-8 small">
        {joinCode && (
          <span className="pill">
            出動 <span className="mono">{joinCode}</span>
          </span>
        )}
        {children}
        <span className="row gap-6">
          <span className={`dot ${online ? 'dot-ok' : 'dot-warn'}`} aria-hidden="true" />
          {online ? '4G' : '圏外'}
        </span>
        <button type="button" className="btn-small" onClick={exit}>
          役割変更
        </button>
      </div>
    </header>
  );
}
