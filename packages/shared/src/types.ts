import type { Timestamp } from 'firebase/firestore';

/** members 台帳の役割（Firestore ルールで使う） */
export type MemberRole = 'air' | 'base';
/** 端末の役割（アプリ内で使う） */
export type Role = 'input' | 'locator' | 'base';
export type LogStatus = 'sent' | 'confirmed';
export type TimeKey = 'takeoff' | 'arrive' | 'depart' | 'land';

export interface Member {
  role: MemberRole;
  name: string;
}

export interface Mission {
  joinCode: string;
  aircraft: string;
  pilot: string;
  site: string;
  times: Record<TimeKey, Timestamp | null>;
  status: 'active' | 'closed';
  createdAt: Timestamp | null;
  createdBy: string;
}

export interface Fix {
  lat: number;
  lon: number;
  capturedAt: Timestamp;
}

export interface Log {
  seq: number;
  altitude: { value: number; unit: 'ft' | 'm' };
  altitudeFt: number;
  volumeL: number;
  position: Fix | null;
  sentAt: Timestamp;
  receivedAt: Timestamp | null;
  status: LogStatus;
  confirmedAt: Timestamp | null;
  confirmedBy: string | null;
  deviceId: string;
}

export interface Position extends Fix {
  accuracyM: number;
  /** GPS高度（m、平均海面からの高さ）。iPad では正標高が返る */
  gpsAltM: number | null;
  /** GPS高度の精度（m、95%）。古いデータには無い */
  altAccM?: number | null;
  speedKt: number | null;
  headingDeg: number | null;
  receivedAt: Timestamp | null;
  deviceId: string;
}

export interface Device {
  role: Role;
  name: string;
  lastSeenAt: Timestamp | null;
  lastPosition: Position | null;
  appVersion: string;
}

export const TIME_LABELS: Record<TimeKey, string> = {
  takeoff: '離陸時間',
  arrive: '現場到着時間',
  depart: '離脱時間',
  land: '空港着陸時間',
};
