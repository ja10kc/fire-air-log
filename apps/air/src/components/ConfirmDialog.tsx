import type { ReactNode } from 'react';

interface Props {
  title: string;
  children?: ReactNode;
  okLabel: string;
  cancelLabel?: string;
  onOk: () => void;
  onCancel: () => void;
}

/** 大きなボタンの確認画面（出動終了など） */
export default function ConfirmDialog({ title, children, okLabel, cancelLabel = 'キャンセル', onOk, onCancel }: Props) {
  return (
    <div className="modal-back" role="dialog" aria-modal="true" aria-label={title}>
      <div className="modal">
        <span className="modal-title">{title}</span>
        {children && <div className="confirm-body">{children}</div>}
        <div className="modal-actions">
          <button type="button" className="btn-close confirm-cancel" onClick={onCancel}>
            {cancelLabel}
          </button>
          <button type="button" className="btn-save confirm-ok" onClick={onOk}>
            {okLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
