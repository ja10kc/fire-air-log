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
  /** 出動の呼び名（例：11月30日 第1回） */
  label?: string;
  /** 指定すると「出動終了」ボタンを出す（散水入力端末） */
  onEnd?: () => void;
  children?: ReactNode;
}

export default function Header({ title, deviceName, label, onEnd, children }: Props) {
  const online = useOnline();
  return (
    <header className="app-header">
      <div className="row gap-10">
        <span className="app-title">{title}</span>
        <span className="muted mono">{deviceName}</span>
      </div>
      <div className="row gap-8 small">
        {label && <span className="pill pill-active">出動中 · {label}</span>}
        {children}
        <span className="row gap-6">
          <span className={`dot ${online ? 'dot-ok' : 'dot-warn'}`} aria-hidden="true" />
          {online ? '4G' : '圏外'}
        </span>
        {onEnd && (
          <button type="button" className="btn-small btn-end" onClick={onEnd}>
            出動終了
          </button>
        )}
      </div>
    </header>
  );
}
