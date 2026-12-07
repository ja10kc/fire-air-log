import type { Timestamp } from 'firebase/firestore';

/** members 台帳の役割（Firestore ルールで使う） */
export type MemberRole = 'air' | 'base' | 'monitor';
/** 端末の役割（アプリ内で使う） */
export type Role = 'input' | 'locator' | 'base';
export type LogStatus = 'sent' | 'confirmed';
export type TimeKey = 'takeoff' | 'arrive' | 'depart' | 'land';

export interface Member {
  role: MemberRole;
  name: string;
}

export interface Mission {
  /** 出動の呼び名（例：11月30日 第1回）。古いデータには無い */
  label?: string;
  /** 基地PCの「過去の出動」一覧から削除（非表示）にした。データ自体は残す */
  hidden?: boolean;
  hiddenAt?: unknown;
  hiddenBy?: string;
  /** 出動した日（YYYY-MM-DD）と、その日の何回目か */
  dayKey?: string;
  dayNo?: number;
  startedAt?: Timestamp | null;
  endedAt?: Timestamp | null;
  /** 終了し忘れて、次の出動の開始時に自動で終了したもの */
  autoClosed?: boolean;
  /** 旧方式の参加コード（今は使わない） */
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
  /** 位置の出どころ：散水用iPad自身のGPS（input）／位置送信端末の最新位置（locator）。古いログには無い */
  source?: 'input' | 'locator';
  /** 水平の誤差（m）。分からないときは null */
  accM?: number | null;
}

/** 修正・取消の記録（ログに追記していく。消したり書き換えたりはしない） */
export interface Revision {
  /** 修正した時刻（端末の時計） */
  at: Timestamp;
  /** 修正した端末・担当の名前 */
  by: string;
  role: MemberRole;
  kind: 'edit' | 'void';
  /** 例：「高度 100→120ft、散水量 300→350L」「取消」 */
  note: string;
}

export interface Log {
  /** 表示する散水回数。取消があると、後ろのログは番号を詰める */
  seq: number;
  /** 送信したときの番号（番号を詰めても変わらない）。古いデータには無い */
  originalSeq?: number;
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
  /** 取消したログ。集計に含めず、番号も振らない */
  voided?: boolean;
  revisions?: Revision[];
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

/** 今の出動（config/current）。1機体制なので出動は常に1つだけ */
export interface CurrentState {
  missionId: string | null;
  updatedAt: Timestamp | null;
  by: string;
}
