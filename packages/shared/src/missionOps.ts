import { useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from './firebase';
import { fmtDate, fmtHM, toDate } from './units';
import type { CurrentState, Mission } from './types';

/** 今の出動を指す文書（全端末がこれを見て、待機中／出動中を切り替える） */
export const currentRef = () => doc(db, 'config', 'current');

export interface CurrentMission {
  loading: boolean;
  /** 出動中なら出動のID、待機中なら null */
  missionId: string | null;
  mission: Mission | null;
}

/**
 * 今の出動を監視する。出動が始まる・終わると自動で切り替わる。
 * userId にはログイン済み（members に登録済み）のときだけ値を渡す。
 * ログイン前に監視を始めると権限エラーで監視が止まってしまうため。
 */
export function useCurrentMission(userId: string | null | undefined): CurrentMission {
  const [missionId, setMissionId] = useState<string | null>(null);
  const [loadingId, setLoadingId] = useState(true);
  const [mission, setMission] = useState<Mission | null>(null);
  /** 監視がエラーで止まったときに、張り直すための番号 */
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!userId) {
      setMissionId(null);
      setLoadingId(true);
      return;
    }
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsub = onSnapshot(
      currentRef(),
      (snap) => {
        const v = snap.data() as CurrentState | undefined;
        setMissionId(v?.missionId ?? null);
        setLoadingId(false);
      },
      () => {
        // 一時的なエラーでも監視が止まったままにならないよう、5秒後に張り直す
        setLoadingId(false);
        timer = setTimeout(() => setRetry((n) => n + 1), 5000);
      },
    );
    return () => {
      unsub();
      if (timer) clearTimeout(timer);
    };
  }, [userId, retry]);

  useEffect(() => {
    setMission(null);
    if (!userId || !missionId) return;
    return onSnapshot(
      doc(db, 'missions', missionId),
      (snap) => setMission(snap.exists() ? (snap.data({ serverTimestamps: 'estimate' }) as Mission) : null),
      () => {
        /* 読めないときは出動情報なしで続ける */
      },
    );
  }, [userId, missionId, retry]);

  // 終了済みの出動を指していたら待機中として扱う（念のため）
  const active = missionId && !(mission && mission.status === 'closed') ? missionId : null;
  return { loading: loadingId, missionId: active, mission: active ? mission : null };
}

/** 出動の呼び名。古いデータ（呼び名なし）は作成日時で表す */
export function missionLabel(m: Mission | null | undefined): string {
  if (!m) return '';
  if (m.label) return m.label;
  const d = toDate(m.createdAt);
  return d ? `${d.getMonth() + 1}月${d.getDate()}日 ${fmtHM(d)} の出動` : '出動';
}

/**
 * 出動を開始する。終了し忘れた出動があれば、先に自動で終了扱いにする。
 * 呼び名は「11月30日 第1回」（その日の何回目か）。
 */
/** 指定時間で打ち切る（通信が不安定なときに画面が止まらないように） */
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

export async function startMission(byName: string | null | undefined): Promise<string> {
  const by = (byName ?? '').trim() || '不明な端末';
  const now = new Date();
  const dayKey = fmtDate(now);
  let dayNo = 1;
  try {
    const snap = await withTimeout(getDocs(query(collection(db, 'missions'), where('dayKey', '==', dayKey))), 4000);
    dayNo = snap.size + 1;
  } catch {
    /* 通信できない・時間がかかるときは第1回として始める */
  }
  let prevId: string | null = null;
  try {
    const cur = await withTimeout(getDoc(currentRef()), 4000);
    prevId = (cur.data() as CurrentState | undefined)?.missionId ?? null;
  } catch {
    /* 読めないときは前の出動の自動終了を省く */
  }

  const batch = writeBatch(db);
  if (prevId) {
    batch.update(doc(db, 'missions', prevId), { status: 'closed', endedAt: serverTimestamp(), autoClosed: true });
  }
  const ref = doc(collection(db, 'missions'));
  batch.set(ref, {
    label: `${now.getMonth() + 1}月${now.getDate()}日 第${dayNo}回`,
    dayKey,
    dayNo,
    joinCode: '',
    aircraft: '',
    pilot: '',
    site: '',
    times: { takeoff: null, arrive: null, depart: null, land: null },
    status: 'active',
    createdAt: serverTimestamp(),
    startedAt: serverTimestamp(),
    endedAt: null,
    createdBy: by,
  });
  batch.set(currentRef(), { missionId: ref.id, updatedAt: serverTimestamp(), by });
  // 通信断でも端末内に保存され、回復後に送信されるため待たない
  batch.commit().catch(() => {});
  return ref.id;
}

/** 出動を終了して、全端末を待機中に戻す */
export function endMission(missionId: string, byName: string): Promise<void> {
  const by = (byName ?? '').trim() || '不明な端末';
  const batch = writeBatch(db);
  batch.update(doc(db, 'missions', missionId), { status: 'closed', endedAt: serverTimestamp() });
  batch.set(currentRef(), { missionId: null, updatedAt: serverTimestamp(), by });
  return batch.commit();
}
