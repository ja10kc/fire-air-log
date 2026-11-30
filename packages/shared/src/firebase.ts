import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
import { firebaseConfig } from './config';

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

// 端末内キャッシュを有効にする。通信が切れている間の書き込みは端末に保存され、
// 再読み込みやアプリの再起動をはさんでも、通信が戻ると自動で送信される。
export const db = initializeFirestore(app, {
  // 値が未設定（undefined）の項目があっても書き込みを止めない
  ignoreUndefinedProperties: true,
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});

/** iOS / ブラウザに、保存データを自動削除しないよう求める */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (navigator.storage && navigator.storage.persist) {
      return await navigator.storage.persist();
    }
  } catch {
    /* 未対応の環境では何もしない */
  }
  return false;
}
