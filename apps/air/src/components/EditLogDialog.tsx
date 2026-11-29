import { useState } from 'react';
import { editNote, originalSeqOf, type LogRow } from '@fal/shared';

interface Props {
  row: LogRow;
  onSave: (alt: number, vol: number) => void;
  onVoid: () => void;
  onClose: () => void;
}

const ALT_STEP = { ft: 10, m: 5 } as const;
const VOL_STEP = 50;

/** 散水ログの修正・取消の画面（特大ボタン）。取消は2回押して確定 */
export default function EditLogDialog({ row, onSave, onVoid, onClose }: Props) {
  const l = row.data;
  const unit = l.altitude.unit;
  const [alt, setAlt] = useState(l.altitude.value);
  const [vol, setVol] = useState(l.volumeL);
  const [voidArmed, setVoidArmed] = useState(false);
  const note = editNote(l, alt, vol);
  const orig = originalSeqOf(l);

  return (
    <div className="modal-back" role="dialog" aria-modal="true" aria-label={`#${l.seq} を修正`}>
      <div className="modal">
        <div className="row between">
          <span className="modal-title">
            #{l.seq} を修正{orig !== l.seq && <span className="muted small">（元#{orig}）</span>}
          </span>
          <span className="small muted">修正すると「地上未確認」に戻ります</span>
        </div>

        <div className="edit-grid">
          <span className="edit-label">散水量</span>
          <button type="button" className="pm-btn" aria-label="散水量を減らす" onClick={() => setVol((v) => Math.max(0, v - VOL_STEP))}>
            −
          </button>
          <span className="edit-val mono">{vol} L</span>
          <button type="button" className="pm-btn" aria-label="散水量を増やす" onClick={() => setVol((v) => Math.min(5000, v + VOL_STEP))}>
            ＋
          </button>

          <span className="edit-label">散水高度</span>
          <button type="button" className="pm-btn" aria-label="高度を下げる" onClick={() => setAlt((v) => Math.max(0, v - ALT_STEP[unit]))}>
            −
          </button>
          <span className="edit-val mono">
            {alt} {unit}
          </span>
          <button type="button" className="pm-btn" aria-label="高度を上げる" onClick={() => setAlt((v) => v + ALT_STEP[unit])}>
            ＋
          </button>
        </div>

        <div className="edit-diff">{note ? `変更：${note}` : '変更はまだありません'}</div>

        <div className="modal-actions">
          {voidArmed ? (
            <button type="button" className="btn-void is-armed" onClick={onVoid}>
              本当に取消する
            </button>
          ) : (
            <button type="button" className="btn-void" onClick={() => setVoidArmed(true)}>
              このログを取消
            </button>
          )}
          <button type="button" className="btn-save" disabled={!note} onClick={() => onSave(alt, vol)}>
            修正を確定
          </button>
        </div>
        <button type="button" className="btn-close" onClick={onClose}>
          閉じる（変更しない）
        </button>
      </div>
    </div>
  );
}
