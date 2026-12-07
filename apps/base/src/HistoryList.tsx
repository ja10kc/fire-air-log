import { useEffect, useState } from 'react';
import { collection, doc, getDocs, onSnapshot, orderBy, query, serverTimestamp, updateDoc } from 'firebase/firestore';
import { currentRef, db, fmtDate, fmtHM, missionLabel, toDate, type CurrentState, type Log, type Mission } from '@fal/shared';
import { downloadCsv } from './csv';

interface Props {
  /** 削除した人として記録する名前（基地PCのアカウント名） */
  by: string;
  onPick: (missionId: string) => void;
  /** true：見るだけ（モニター用iPad）。削除・元に戻すを出さず、削除した出動も出さない */
  readOnly?: boolean;
}

interface Row {
  id: string;
  data: Mission;
}

/**
 * 過去の出動の一覧（新しい順・保存期間なし）。
 * 「削除」は一覧から外すだけで、データは消さない。削除の直前にCSVを自動で保存する。
 */
export default function HistoryList({ by, onPick, readOnly = false }: Props) {
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState('');
  const [asking, setAsking] = useState<Row | null>(null);
  const [busy, setBusy] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  /** 今の出動（これだけは削除できない） */
  const [currentId, setCurrentId] = useState<string | null>(null);

  useEffect(
    () =>
      onSnapshot(
        currentRef(),
        (snap) => setCurrentId((snap.data() as CurrentState | undefined)?.missionId ?? null),
        () => {},
      ),
    [],
  );

  useEffect(
    () =>
      onSnapshot(
        query(collection(db, 'missions'), orderBy('createdAt', 'desc')),
        (snap) => setRows(snap.docs.map((d) => ({ id: d.id, data: d.data({ serverTimestamps: 'estimate' }) as Mission }))),
        (err) => setError(`過去の出動を読み込めません（${err.code}）`),
      ),
    [],
  );

  // 1回目のクリック：確認画面を出す。2回目（確認画面の「削除する」）：CSVを保存してから一覧から外す
  const remove = async (r: Row) => {
    setBusy(true);
    setError('');
    try {
      const snap = await getDocs(collection(db, 'missions', r.id, 'logs'));
      downloadCsv(
        r.data,
        snap.docs.map((d) => d.data({ serverTimestamps: 'estimate' }) as Log),
      );
      await updateDoc(doc(db, 'missions', r.id), {
        hidden: true,
        hiddenAt: serverTimestamp(),
        hiddenBy: by,
        // 改修前の「出動中」のまま残っていた出動は、終了扱いにしてから一覧から外す
        ...(r.data.status === 'active' ? { status: 'closed', endedAt: serverTimestamp(), autoClosed: true } : {}),
      });
      setAsking(null);
    } catch (err) {
      setError(`削除できません（${(err as { code?: string }).code ?? (err as Error).message}）`);
    } finally {
      setBusy(false);
    }
  };
  const restore = (r: Row) => {
    updateDoc(doc(db, 'missions', r.id), { hidden: false }).catch((err) => setError(`元に戻せません（${err.code}）`));
  };

  const hiddenCount = rows.filter((r) => r.data.hidden).length;
  const visible = rows.filter((r) => (showHidden && !readOnly) || !r.data.hidden);

  return (
    <div className="panel col gap-8">
      <div className="history-tools">
        <b>過去の出動（新しい順）</b>
        {hiddenCount > 0 && !readOnly && (
          <button type="button" className="btn-small" onClick={() => setShowHidden((v) => !v)}>
            {showHidden ? '削除した出動を隠す' : `削除した出動を表示（${hiddenCount}件）`}
          </button>
        )}
      </div>
      {error && <p className="warn">{error}</p>}
      {visible.length === 0 && !error && <div className="empty">まだ出動の記録はありません</div>}
      <div className="history-list">
        {visible.map((r) => {
          const m = r.data;
          const start = toDate(m.startedAt ?? m.createdAt);
          const end = toDate(m.endedAt);
          // 今の出動だけが「出動中」。改修前に作られて終了していない出動は「未終了（旧）」として削除できる
          const active = m.status === 'active' && r.id === currentId;
          const stale = m.status === 'active' && r.id !== currentId;
          return (
            <div key={r.id} className={`history-item ${m.hidden ? 'is-hidden' : ''}`}>
              <button type="button" className="history-row" onClick={() => onPick(r.id)}>
                <span className="history-label">{missionLabel(m)}</span>
                <span className="mono small">
                  {fmtDate(start)} {fmtHM(start)}〜{end ? fmtHM(end) : ''}
                </span>
                <span className="small">{m.pilot || '操縦士 未入力'}</span>
                <span className="small grow">{m.site || '場所 未入力'}</span>
                <span className={`pill ${active ? 'pill-active' : 'pill-gray'}`}>
                  {m.hidden ? '削除済' : active ? '出動中' : stale ? '未終了（旧）' : m.autoClosed ? '自動で終了' : '終了'}
                </span>
              </button>
              {readOnly ? null : m.hidden ? (
                <button type="button" className="btn-restore" onClick={() => restore(r)}>
                  元に戻す
                </button>
              ) : (
                // 出動中のものは削除できない（先に出動を終了する）
                <button
                  type="button"
                  className="btn-del"
                  disabled={active}
                  title={active ? '出動中は削除できません' : '一覧から削除'}
                  onClick={() => setAsking(r)}
                >
                  削除
                </button>
              )}
            </div>
          );
        })}
      </div>

      {asking && (
        <div className="modal-back" role="alertdialog" aria-modal="true" aria-label="削除の確認" onClick={() => !busy && setAsking(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <b className="modal-title">本当に削除しますか？</b>
            <p>
              <b>{missionLabel(asking.data)}</b>（{asking.data.pilot || '操縦士 未入力'} · {asking.data.site || '場所 未入力'}）を一覧から削除します。
            </p>
            <p className="small muted">
              削除する直前に、この出動の記録をCSVファイルで自動保存します（「ダウンロード」フォルダ）。
              記録のデータそのものは消えません。間違えたときは「削除した出動を表示」から元に戻せます。
            </p>
            <div className="row between gap-8">
              <button type="button" className="btn" onClick={() => setAsking(null)} disabled={busy}>
                キャンセル
              </button>
              <button type="button" className="btn btn-danger" onClick={() => remove(asking)} disabled={busy}>
                {busy ? '削除しています…' : '削除する'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** 「過去の出動」ボタンで開く画面（一覧だけ。出動開始のボタンは置かない） */
export function HistoryPage({
  by,
  onMenu,
  onBack,
  onPick,
  readOnly = false,
}: {
  by: string;
  onMenu?: () => void;
  onBack: () => void;
  onPick: (id: string) => void;
  readOnly?: boolean;
}) {
  return (
    <div className="page">
      <header className="topbar">
        <div className="row gap-16 wrap">
          {onMenu && (
            <button type="button" className="btn-nav btn-menu" onClick={onMenu}>
              ≡ メニューに戻る
            </button>
          )}
          <span className="brand">{readOnly ? '空中消火 モニター' : '空中消火'}</span>
          <span className="pill pill-gray">過去の出動</span>
        </div>
        <button type="button" className="btn-nav" onClick={onBack}>
          ← 空中消火の画面に戻る
        </button>
      </header>
      <main className="standby-main">
        <HistoryList by={by} onPick={onPick} readOnly={readOnly} />
      </main>
    </div>
  );
}
