import { useEffect, useState } from 'react';
import { collection, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db, fmtDate, fmtHM, missionLabel, toDate, type Mission } from '@fal/shared';

interface Props {
  onPick: (missionId: string) => void;
}

/** 過去の出動の一覧（新しい順・保存期間なし） */
export default function HistoryList({ onPick }: Props) {
  const [rows, setRows] = useState<{ id: string; data: Mission }[]>([]);
  const [error, setError] = useState('');

  useEffect(
    () =>
      onSnapshot(
        query(collection(db, 'missions'), orderBy('createdAt', 'desc')),
        (snap) => setRows(snap.docs.map((d) => ({ id: d.id, data: d.data({ serverTimestamps: 'estimate' }) as Mission }))),
        (err) => setError(`過去の出動を読み込めません（${err.code}）`),
      ),
    [],
  );

  return (
    <div className="panel col gap-8">
      <b>過去の出動（新しい順）</b>
      {error && <p className="warn">{error}</p>}
      {rows.length === 0 && !error && <div className="empty">まだ出動の記録はありません</div>}
      <div className="history-list">
        {rows.map((r) => {
          const m = r.data;
          const start = toDate(m.startedAt ?? m.createdAt);
          const end = toDate(m.endedAt);
          return (
            <button key={r.id} type="button" className="history-row" onClick={() => onPick(r.id)}>
              <span className="history-label">{missionLabel(m)}</span>
              <span className="mono small">
                {fmtDate(start)} {fmtHM(start)}〜{end ? fmtHM(end) : ''}
              </span>
              <span className="small">{m.pilot || '操縦士 未入力'}</span>
              <span className="small grow">{m.site || '場所 未入力'}</span>
              <span className={`pill ${m.status === 'active' ? 'pill-active' : 'pill-gray'}`}>
                {m.status === 'active' ? '出動中' : m.autoClosed ? '自動で終了' : '終了'}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** 「過去の出動」ボタンで開く画面（一覧だけ。出動開始のボタンは置かない） */
export function HistoryPage({ onMenu, onBack, onPick }: { onMenu: () => void; onBack: () => void; onPick: (id: string) => void }) {
  return (
    <div className="page">
      <header className="topbar">
        <div className="row gap-16 wrap">
          <button type="button" className="btn-small btn-menu" onClick={onMenu}>
            ≡ メニュー
          </button>
          <span className="brand">空中消火</span>
          <span className="pill pill-gray">過去の出動</span>
        </div>
        <button type="button" className="btn-small" onClick={onBack}>
          ← 空中消火の画面に戻る
        </button>
      </header>
      <main className="standby-main">
        <HistoryList onPick={onPick} />
      </main>
    </div>
  );
}
