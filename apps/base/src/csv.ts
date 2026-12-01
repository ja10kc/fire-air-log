import { fmtDate, fmtHM, fmtHMS, missionLabel, originalSeqOf, toDate, type Log, type Mission } from '@fal/shared';

const esc = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** 活動記録を CSV（Excel で開ける UTF-8 BOM 付き）でダウンロードする */
export function downloadCsv(mission: Mission, logs: Log[]): void {
  const head = [
    ['出動', missionLabel(mission)],
    ['出動コード', mission.joinCode ?? ''],
    ['機体番号', mission.aircraft],
    ['操縦士', mission.pilot],
    ['場所', mission.site],
    ['離陸', fmtHM(toDate(mission.times?.takeoff))],
    ['現場到着', fmtHM(toDate(mission.times?.arrive))],
    ['離脱', fmtHM(toDate(mission.times?.depart))],
    ['空港着陸', fmtHM(toDate(mission.times?.land))],
    [],
    ['散水回数', '元の番号', '送信時刻', '受信時刻', '高度', '単位', '高度(ft)', '散水量(L)', '緯度', '経度', '状態', '確認時刻', '確認者', '修正・取消の履歴'],
  ];
  const rows = [...logs]
    .sort((a, b) => (toDate(a.sentAt)?.getTime() ?? 0) - (toDate(b.sentAt)?.getTime() ?? 0))
    .map((l) => [
      l.voided ? '' : l.seq,
      originalSeqOf(l),
      fmtHMS(toDate(l.sentAt)),
      fmtHMS(toDate(l.receivedAt)),
      l.altitude.value,
      l.altitude.unit,
      l.altitudeFt,
      l.volumeL,
      l.position?.lat ?? '',
      l.position?.lon ?? '',
      l.voided ? '取消' : l.status === 'confirmed' ? '確認済' : '未確認',
      fmtHMS(toDate(l.confirmedAt)),
      l.confirmedBy ?? '',
      (l.revisions ?? []).map((r) => `${fmtHMS(toDate(r.at))} ${r.by}（${r.role === 'air' ? '機上' : '基地'}）${r.note}`).join(' / '),
    ]);
  const text = '﻿' + [...head, ...rows].map((r) => r.map(esc).join(',')).join('\r\n');
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  // ファイル名に使えない文字は取り除く
  const name = (mission.label || mission.joinCode || fmtHM(toDate(mission.createdAt)).replace(':', '')).replace(/[\\/:*?"<>|\s]/g, '');
  a.download = `空中消火記録_${fmtDate(toDate(mission.createdAt)) || fmtDate(new Date())}_${name}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
