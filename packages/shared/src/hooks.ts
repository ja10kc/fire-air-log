import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db } from './firebase';
import { APP_VERSION } from './config';
import type { Member, Role } from './types';

/** 端末ごとに固定のID（初回に生成して端末内に保存） */
export function getDeviceId(): string {
  const KEY = 'fal.deviceId';
  try {
    let id = localStorage.getItem(KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(KEY, id);
    }
    return id;
  } catch {
    return 'unknown-device';
  }
}

/** useState と同じ使い方で、値を端末内（localStorage）にも保存する */
export function usePersistedState<T>(key: string, initial: T): [T, (v: T | ((prev: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? initial : (JSON.parse(raw) as T);
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* 保存できない環境では無視 */
    }
  }, [key, value]);
  return [value, setValue];
}

/** 指定間隔で現在時刻（ミリ秒）を返す。経過秒の表示更新用 */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

export interface AuthState {
  loading: boolean;
  user: User | null;
  member: Member | null;
  /** 'not-registered' = members 台帳に未登録 */
  memberError?: string;
}

/** ログイン状態と members 台帳の登録内容 */
export function useAuthState(): AuthState {
  const [state, setState] = useState<AuthState>({ loading: true, user: null, member: null });
  useEffect(() => {
    let unsubMember: (() => void) | null = null;
    const unsub = onAuthStateChanged(auth, (user) => {
      if (unsubMember) unsubMember();
      unsubMember = null;
      if (!user) {
        setState({ loading: false, user: null, member: null });
        return;
      }
      setState({ loading: true, user, member: null });
      unsubMember = onSnapshot(
        doc(db, 'members', user.uid),
        (snap) => {
          if (snap.exists()) setState({ loading: false, user, member: snap.data() as Member });
          else if (!snap.metadata.fromCache)
            setState({ loading: false, user, member: null, memberError: 'not-registered' });
        },
        (err) => setState({ loading: false, user, member: null, memberError: err.code }),
      );
    });
    return () => {
      unsub();
      if (unsubMember) unsubMember();
    };
  }, []);
  return state;
}

/** 30秒ごと（と画面復帰時）に、この端末が生きていることを devices に書き込む */
export function useHeartbeat(missionId: string | null, role: Role, name: string): void {
  useEffect(() => {
    if (!missionId) return;
    const id = getDeviceId();
    const beat = () => {
      setDoc(
        doc(db, 'missions', missionId, 'devices', id),
        { role, name, lastSeenAt: serverTimestamp(), appVersion: APP_VERSION },
        { merge: true },
      ).catch(() => {
        /* 通信断の間は端末内に保留され、回復後に送信される */
      });
    };
    beat();
    const t = setInterval(beat, 30_000);
    const onVis = () => {
      if (document.visibilityState === 'visible') beat();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [missionId, role, name]);
}

/** 画面の自動消灯・ロックを防ぐ。画面復帰時にかけ直す。戻り値は有効かどうか */
export function useWakeLock(active: boolean): boolean {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    if (!active) return;
    let sentinel: WakeLockSentinel | null = null;
    let cancelled = false;
    const request = async () => {
      try {
        if ('wakeLock' in navigator && document.visibilityState === 'visible') {
          sentinel = await navigator.wakeLock.request('screen');
          if (cancelled) {
            await sentinel.release();
            return;
          }
          setOk(true);
          sentinel.addEventListener('release', () => setOk(false));
        }
      } catch {
        setOk(false);
      }
    };
    request();
    const onVis = () => {
      if (document.visibilityState === 'visible' && !cancelled) request();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVis);
      if (sentinel) sentinel.release().catch(() => {});
    };
  }, [active]);
  return ok;
}
