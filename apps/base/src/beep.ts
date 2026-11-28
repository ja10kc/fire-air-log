let ctx: AudioContext | null = null;

/** 未確認ログの到着を知らせる短い警告音（2回） */
export function beep(): void {
  try {
    ctx ??= new AudioContext();
    const t0 = ctx.currentTime;
    for (const offset of [0, 0.25]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.15, t0 + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + offset + 0.18);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t0 + offset);
      osc.stop(t0 + offset + 0.2);
    }
  } catch {
    /* 音を出せない環境では無視 */
  }
}
