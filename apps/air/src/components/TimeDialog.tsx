import { useState } from 'react';

interface Props {
  label: string;
  value: Date | null;
  onSave: (d: Date | null) => void;
  onClose: () => void;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** 時刻（時・分）の修正。特大ボタンで調整し、「確定」で保存 */
export default function TimeDialog({ label, value, onSave, onClose }: Props) {
  const start = value ?? new Date();
  const [h, setH] = useState(start.getHours());
  const [m, setM] = useState(start.getMinutes());

  const addMin = (d: number) => {
    let total = h * 60 + m + d;
    total = ((total % 1440) + 1440) % 1440;
    setH(Math.floor(total / 60));
    setM(total % 60);
  };
  const setNow = () => {
    const n = new Date();
    setH(n.getHours());
    setM(n.getMinutes());
  };
  const save = () => {
    // 日付は元の値（未入力なら今日）のまま、時・分だけを変える
    const d = new Date(value ?? new Date());
    d.setHours(h, m, 0, 0);
    onSave(d);
  };

  return (
    <div className="modal-back" role="dialog" aria-modal="true" aria-label={`${label}の変更`}>
      <div className="modal">
        <div className="row between">
          <span className="modal-title">{label}</span>
          <span className="small muted">変更前：{value ? `${pad(value.getHours())}:${pad(value.getMinutes())}` : '未入力'}</span>
        </div>

        <div className="time-big mono">
          {pad(h)}:{pad(m)}
        </div>

        <div className="time-adjust">
          <button type="button" className="pm-btn" onClick={() => addMin(-60)} aria-label="1時間戻す">−1時</button>
          <button type="button" className="pm-btn" onClick={() => addMin(-5)} aria-label="5分戻す">−5分</button>
          <button type="button" className="pm-btn" onClick={() => addMin(-1)} aria-label="1分戻す">−1分</button>
          <button type="button" className="pm-btn" onClick={() => addMin(1)} aria-label="1分進める">＋1分</button>
          <button type="button" className="pm-btn" onClick={() => addMin(5)} aria-label="5分進める">＋5分</button>
          <button type="button" className="pm-btn" onClick={() => addMin(60)} aria-label="1時間進める">＋1時</button>
        </div>

        <div className="modal-actions">
          <button type="button" className="btn-close" onClick={setNow}>
            現在時刻にする
          </button>
          <button type="button" className="btn-save" onClick={save}>
            確定
          </button>
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-close" onClick={() => onSave(null)}>
            未入力に戻す
          </button>
          <button type="button" className="btn-close" onClick={onClose}>
            閉じる（変更しない）
          </button>
        </div>
      </div>
    </div>
  );
}
