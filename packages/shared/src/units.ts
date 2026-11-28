import type { Timestamp } from 'firebase/firestore';

export const FT_PER_M = 3.28084;
export const ftToM = (ft: number) => ft / FT_PER_M;
export const mToFt = (m: number) => m * FT_PER_M;
export const msToKt = (ms: number) => ms * 1.943844;

const pad = (n: number) => String(n).padStart(2, '0');

export function toDate(ts: Timestamp | Date | null | undefined): Date | null {
  if (!ts) return null;
  if (ts instanceof Date) return ts;
  return typeof ts.toDate === 'function' ? ts.toDate() : null;
}

export function fmtHM(d: Date | null): string {
  return d ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : '--:--';
}

export function fmtHMS(d: Date | null): string {
  return d ? `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` : '--:--:--';
}

export function fmtDate(d: Date | null): string {
  return d ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : '';
}

/** 経過秒数（Timestamp が無いときは null） */
export function ageSeconds(ts: Timestamp | null | undefined, now: number): number | null {
  const d = toDate(ts);
  return d ? Math.max(0, Math.round((now - d.getTime()) / 1000)) : null;
}

export function fmtLatLon(lat: number, lon: number): string {
  return `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
}

/** 紛らわしい文字（0/O, 1/I）を除いた4文字の参加コード */
export function makeJoinCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 4; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}
