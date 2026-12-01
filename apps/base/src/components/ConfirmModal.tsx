import type { ReactNode } from 'react';

interface Props {
  title: string;
  children?: ReactNode;
  okLabel: string;
  cancelLabel?: string;
  /** 実行ボタンを赤くする */
  danger?: boolean;
  onOk: () => void;
  onCancel: () => void;
}

/** 確認画面（ログアウト・アプリを閉じるなど）。1回目のクリックでこれを出し、2回目（実行ボタン）で実行する */
export default function ConfirmModal({ title, children, okLabel, cancelLabel = 'キャンセル', danger, onOk, onCancel }: Props) {
  return (
    <div className="modal-back" role="alertdialog" aria-modal="true" aria-label={title} onClick={onCancel}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <b className="modal-title">{title}</b>
        {children}
        <div className="row between gap-8">
          <button type="button" className="btn" onClick={onCancel} autoFocus>
            {cancelLabel}
          </button>
          <button type="button" className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={onOk}>
            {okLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
