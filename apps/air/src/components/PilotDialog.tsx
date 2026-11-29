import { useState } from 'react';

interface Props {
  /** 登録済みの操縦士名（全端末で共通） */
  names: string[];
  current: string;
  onPick: (name: string) => void;
  onAdd: (name: string) => void;
  onRemove: (name: string) => void;
  onClose: () => void;
}

/** 操縦士名の選択と登録・削除 */
export default function PilotDialog({ names, current, onPick, onAdd, onRemove, onClose }: Props) {
  const [newName, setNewName] = useState('');
  const [removing, setRemoving] = useState<string | null>(null);
  const [editMode, setEditMode] = useState(names.length === 0);

  const add = () => {
    const n = newName.trim();
    if (!n) return;
    onAdd(n);
    setNewName('');
  };

  return (
    <div className="modal-back" role="dialog" aria-modal="true" aria-label="操縦士名">
      <div className="modal">
        <div className="row between">
          <span className="modal-title">操縦士名</span>
          <button type="button" className="btn-small" onClick={() => setEditMode((v) => !v)}>
            {editMode ? '登録・削除を終える' : '登録・削除'}
          </button>
        </div>

        {names.length === 0 && <p className="muted">まだ登録がありません。下の欄に名前を入力して「登録」を押してください。</p>}

        <div className="pilot-grid">
          {names.map((n) =>
            editMode ? (
              <div key={n} className="pilot-item">
                <span className="grow">{n}</span>
                {removing === n ? (
                  <button type="button" className="btn-small btn-danger" onClick={() => { onRemove(n); setRemoving(null); }}>
                    削除する
                  </button>
                ) : (
                  <button type="button" className="btn-small" onClick={() => setRemoving(n)}>
                    削除
                  </button>
                )}
              </div>
            ) : (
              <button key={n} type="button" className={`pilot-choice ${n === current ? 'is-active' : ''}`} onClick={() => onPick(n)}>
                {n}
              </button>
            ),
          )}
        </div>

        {editMode && (
          <div className="row gap-8">
            <input
              className="field grow"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && add()}
              placeholder="例：山田 一郎"
              aria-label="登録する操縦士名"
            />
            <button type="button" className="btn-big btn-secondary" onClick={add} disabled={!newName.trim()}>
              登録
            </button>
          </div>
        )}

        <div className="modal-actions">
          <button type="button" className="btn-close" onClick={() => onPick('')}>
            未選択に戻す
          </button>
          <button type="button" className="btn-close" onClick={onClose}>
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
}
