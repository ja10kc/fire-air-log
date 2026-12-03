let ctx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  try {
    ctx ??= new AudioContext();
    // 音が止められた状態（画面をまだ操作していないなど）なら再開する
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  } catch {
    return null;
  }
}

// 念のため、画面に最初に触れたときにも音を出せる状態にしておく
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', () => getCtx(), { passive: true });
}

/** 未確認ログの到着を知らせる短い警告音（2回） */
export function beep(): void {
  const c = getCtx();
  if (!c) return; // 音を出せない環境では何もしない
  try {
    const t0 = c.currentTime + 0.02;
    for (const offset of [0, 0.25]) {
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = 'square';
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.15, t0 + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + offset + 0.18);
      osc.connect(gain).connect(c.destination);
      osc.start(t0 + offset);
      osc.stop(t0 + offset + 0.2);
    }
  } catch {
    /* 音を出せない環境では無視 */
  }
}
