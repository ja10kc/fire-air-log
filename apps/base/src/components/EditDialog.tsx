import { useState } from 'react';
import { editNote, originalSeqOf, type Log } from '@fal/shared';

interface Props {
  row: { id: string; data: Log };
  onSave: (alt: number, vol: number) => void;
  onVoid: () => void;
  onClose: () => void;
}

/** 基地PCでの散水ログの修正・取消（無線で報告を受けて地上で訂正する場合など） */
export default function EditDialog({ row, onSave, onVoid, onClose }: Props) {
  const l = row.data;
  const unit = l.altitude.unit;
  const [alt, setAlt] = useState(l.altitude.value);
  const [vol, setVol] = useState(l.volumeL);
  const [voidArmed, setVoidArmed] = useState(false);
  const note = editNote(l, alt, vol);
  const orig = originalSeqOf(l);
  const num = (v: string) => Math.max(0, Math.round(Number(v) || 0));

  return (
    <div className="modal-back" role="dialog" aria-modal="true" aria-label={`#${l.seq} を修正`} onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="row between">
          <b className="modal-title">
            #{l.seq} を修正{orig !== l.seq && <span className="muted small">（元#{orig}）</span>}
          </b>
          <span className="small muted">基地で修正したログは「確認済」になり、機上のiPadにも表示されます</span>
        </div>

        <div className="edit-grid">
          <label htmlFor="edit-vol">散水量（L）</label>
          <button type="button" className="btn" onClick={() => setVol((v) => Math.max(0, v - 50))}>−50</button>
          <input id="edit-vol" className="edit-input mono" type="number" min={0} step={10} value={vol} onChange={(e) => setVol(num(e.target.value))} />
          <button type="button" className="btn" onClick={() => setVol((v) => v + 50)}>＋50</button>

          <label htmlFor="edit-alt">散水高度（{unit}）</label>
          <button type="button" className="btn" onClick={() => setAlt((v) => Math.max(0, v - (unit === 'ft' ? 10 : 5)))}>
            −{unit === 'ft' ? 10 : 5}
          </button>
          <input id="edit-alt" className="edit-input mono" type="number" min={0} step={unit === 'ft' ? 10 : 5} value={alt} onChange={(e) => setAlt(num(e.target.value))} />
          <button type="button" className="btn" onClick={() => setAlt((v) => v + (unit === 'ft' ? 10 : 5))}>
            ＋{unit === 'ft' ? 10 : 5}
          </button>
        </div>

        <div className="edit-diff">{note ? `変更：${note}` : '変更はまだありません'}</div>

        <div className="row between gap-8">
          {voidArmed ? (
            <button type="button" className="btn btn-danger" onClick={onVoid}>
              本当に取消する（後ろの番号を詰めます）
            </button>
          ) : (
            <button type="button" className="btn btn-quiet" onClick={() => setVoidArmed(true)}>
              このログを取消
            </button>
          )}
          <div className="row gap-8">
            <button type="button" className="btn" onClick={onClose}>
              閉じる
            </button>
            <button type="button" className="btn btn-primary" disabled={!note} onClick={() => onSave(alt, vol)}>
              修正を確定
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
