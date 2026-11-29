import { doc, serverTimestamp, Timestamp, writeBatch } from 'firebase/firestore';
import { db } from './firebase';
import { mToFt } from './units';
import type { Log, MemberRole, Revision } from './types';

export interface LogRow {
  id: string;
  data: Log;
}

export interface Actor {
  name: string;
  role: MemberRole;
}

/** 取消されていないログ */
export const isActive = (l: Log) => !l.voided;

/** 送信したときの番号（番号を詰める前） */
export const originalSeqOf = (l: Log) => l.originalSeq ?? l.seq;

/** 「高度 100→120ft、散水量 300→350L」のような修正内容の説明 */
export function editNote(old: Log, alt: number, vol: number): string {
  const parts: string[] = [];
  if (old.altitude.value !== alt) parts.push(`高度 ${old.altitude.value}→${alt}${old.altitude.unit}`);
  if (old.volumeL !== vol) parts.push(`散水量 ${old.volumeL}→${vol}L`);
  return parts.join('、');
}

/**
 * ログの値（高度・散水量）を修正する。修正前の値は revisions に追記して残す。
 * 機上で直したときは「地上未確認」に戻し、基地で直したときは「確認済」にする。
 * 通信断でも端末内に保存され、回復後に送信される（Promise は送信完了で解決）。
 */
export function editLog(missionId: string, target: LogRow, alt: number, vol: number, actor: Actor): Promise<void> | null {
  const old = target.data;
  const note = editNote(old, alt, vol);
  if (!note) return null;
  const rev: Revision = { at: Timestamp.now(), by: actor.name, role: actor.role, kind: 'edit', note };
  const batch = writeBatch(db);
  batch.update(doc(db, 'missions', missionId, 'logs', target.id), {
    altitude: { value: alt, unit: old.altitude.unit },
    altitudeFt: old.altitude.unit === 'ft' ? alt : Math.round(mToFt(alt)),
    volumeL: vol,
    revisions: [...(old.revisions ?? []), rev],
    ...statusFor(actor),
  });
  return batch.commit();
}

/**
 * ログを取消にし、それより後ろのログの番号を1つずつ詰める。
 * all は同じ出動のログすべて（番号を詰める対象を探すため）。
 */
export function voidLog(missionId: string, target: LogRow, all: LogRow[], actor: Actor): Promise<void> | null {
  const old = target.data;
  if (old.voided) return null;
  const rev: Revision = { at: Timestamp.now(), by: actor.name, role: actor.role, kind: 'void', note: '取消' };
  const batch = writeBatch(db);
  batch.update(doc(db, 'missions', missionId, 'logs', target.id), {
    voided: true,
    revisions: [...(old.revisions ?? []), rev],
    ...statusFor(actor),
  });
  for (const r of all) {
    if (r.id !== target.id && isActive(r.data) && r.data.seq > old.seq) {
      batch.update(doc(db, 'missions', missionId, 'logs', r.id), { seq: r.data.seq - 1 });
    }
  }
  return batch.commit();
}

function statusFor(actor: Actor) {
  return actor.role === 'base'
    ? { status: 'confirmed', confirmedAt: serverTimestamp(), confirmedBy: actor.name }
    : { status: 'sent', confirmedAt: null, confirmedBy: null };
}

/** 最後の修正・取消（無ければ null） */
export function lastRevision(l: Log): Revision | null {
  const r = l.revisions;
  return r && r.length ? r[r.length - 1] : null;
}
