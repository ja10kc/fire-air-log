import { invoke } from '@tauri-apps/api/core';

export type LaunchTarget = 'briefing' | 'weather';

/**
 * USB内のアプリを開く（基地PCアプリ＝exe の中から呼んだときだけ動く）。
 * 開き先は exe と同じ場所の launcher.json に書かれている。
 * 失敗したときは、そのまま画面に出せる日本語のメッセージで Error を投げる。
 */
export async function launch(target: LaunchTarget): Promise<void> {
  if (!('__TAURI_INTERNALS__' in window)) {
    throw new Error('この機能は、USBの基地PCアプリ（fire-air-base.exe）から起動したときだけ使えます。');
  }
  try {
    await invoke('launch', { target });
  } catch (e) {
    throw new Error(typeof e === 'string' ? e : '開けませんでした。');
  }
}

/** 基地PCアプリを終了する（exe の中から呼んだときだけ動く。ブラウザで開いているときは画面を閉じる） */
export async function quitApp(): Promise<void> {
  if (!('__TAURI_INTERNALS__' in window)) {
    window.close();
    return;
  }
  await invoke('quit_app');
}
