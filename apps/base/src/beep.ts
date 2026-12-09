/**
 * 散水ログ到着の警告音（D：チャイム「ピンポーン」＋放水音「ザーッ」、約2秒）。
 * 音量は 大・中・小 の3段階。選んだ音量はこの基地PCに保存する。
 */
export type VolumeLevel = 'high' | 'mid' | 'low';
export const VOLUME_LABEL: Record<VolumeLevel, string> = { high: '大', mid: '中', low: '小' };
const VOLUME_GAIN: Record<VolumeLevel, number> = { high: 1.6, mid: 0.8, low: 0.35 };
const KEY = 'fal.base.volume';

export function getVolume(): VolumeLevel {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'high' || v === 'mid' || v === 'low') return v;
  } catch {
    /* 保存できない環境では既定値 */
  }
  return 'high';
}

export function setVolume(v: VolumeLevel): void {
  try {
    localStorage.setItem(KEY, v);
  } catch {
    /* 保存できなくても、今回の起動中は使える */
  }
  if (master) master.gain.value = VOLUME_GAIN[v];
}

let ctx: AudioContext | null = null;
let master: GainNode | null = null;

function getCtx(): AudioContext | null {
  try {
    if (!ctx) {
      ctx = new AudioContext();
      // 大きくしても音割れしにくいように、最後に音の大きさをそろえる
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.ratio.value = 4;
      master = ctx.createGain();
      master.gain.value = VOLUME_GAIN[getVolume()];
      master.connect(comp).connect(ctx.destination);
    }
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

function tone(c: AudioContext, out: AudioNode, t: number, freq: number, dur: number, peak: number) {
  const o = c.createOscillator();
  o.type = 'triangle';
  o.frequency.value = freq;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + dur + 0.05);
}

function whoosh(c: AudioContext, out: AudioNode, t: number, dur: number, peak: number) {
  const len = Math.floor(c.sampleRate * (dur + 0.1));
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const s = c.createBufferSource();
  s.buffer = buf;
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 0.8;
  bp.frequency.setValueAtTime(900, t);
  bp.frequency.exponentialRampToValueAtTime(2600, t + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + 0.08);
  g.gain.setValueAtTime(peak, t + dur * 0.6);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(bp).connect(g).connect(out);
  s.start(t);
  s.stop(t + dur + 0.05);
}

/** 散水ログの到着を知らせる。full：ピンポーン＋ザーッ（基地PC）、chime：ピンポーンだけ（モニター用iPad） */
export function beep(kind: 'full' | 'chime' = 'full'): void {
  const c = getCtx();
  if (!c || !master) return; // 音を出せない環境では何もしない
  try {
    const t = c.currentTime + 0.05;
    tone(c, master, t, 784, 0.5, 0.7); // ピン
    tone(c, master, t + 0.35, 622, 0.7, 0.7); // ポーン
    if (kind === 'full') whoosh(c, master, t + 0.9, 1.2, 0.8); // ザーッ
  } catch {
    /* 音を出せない環境では無視 */
  }
}

/** 音を出せる状態か（iPad では画面に一度触れるまで音が出ない） */
export function audioReady(): boolean {
  return !!ctx && ctx.state === 'running';
}

/** 画面のボタンから呼ぶ：音を出せる状態にする */
export function unlockAudio(): Promise<boolean> {
  const c = getCtx();
  if (!c) return Promise.resolve(false);
  return c.resume().then(() => c.state === 'running').catch(() => false);
}
