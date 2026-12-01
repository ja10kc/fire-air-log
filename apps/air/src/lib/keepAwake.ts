import { useEffect, useState } from 'react';

/**
 * 画面の自動ロック（スリープ）を防ぐ。2つの方法を同時に使う。
 *  1. Wake Lock（iPadOS 18.4 以降のホーム画面アプリで有効）
 *  2. 音の出ない小さな動画を、見えない形で繰り返し再生する（古い iPadOS や Wake Lock が外れたときの予備）
 * どちらも外れることがあるため、画面復帰時・画面に触れたとき・15秒ごとにかけ直す。
 * 戻り値は、どちらかが効いているかどうか。
 */
export function useKeepAwake(active: boolean): boolean {
  const [lockOk, setLockOk] = useState(false);
  const [videoOk, setVideoOk] = useState(false);

  useEffect(() => {
    if (!active) {
      setLockOk(false);
      setVideoOk(false);
      return;
    }
    let cancelled = false;
    let sentinel: WakeLockSentinel | null = null;
    let requesting = false;

    // 1. Wake Lock
    const requestLock = async () => {
      if (cancelled || requesting || sentinel || document.visibilityState !== 'visible') return;
      if (!('wakeLock' in navigator)) return;
      requesting = true;
      try {
        const s = await navigator.wakeLock.request('screen');
        if (cancelled) {
          s.release().catch(() => {});
          return;
        }
        sentinel = s;
        setLockOk(true);
        s.addEventListener('release', () => {
          sentinel = null;
          setLockOk(false);
          // 外れたら（画面が見えている間は）すぐにかけ直す
          if (!cancelled) setTimeout(requestLock, 1000);
        });
      } catch {
        setLockOk(false);
      } finally {
        requesting = false;
      }
    };

    // 2. 見えない動画
    const video = document.createElement('video');
    video.src = `${import.meta.env.BASE_URL}keepawake.mp4`;
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    video.setAttribute('muted', '');
    video.setAttribute('aria-hidden', 'true');
    Object.assign(video.style, {
      position: 'fixed',
      left: '0',
      bottom: '0',
      width: '2px',
      height: '2px',
      opacity: '0.01',
      pointerEvents: 'none',
      zIndex: '-1',
    });
    document.body.appendChild(video);
    const onPlaying = () => setVideoOk(true);
    const onStopped = () => setVideoOk(false);
    video.addEventListener('playing', onPlaying);
    video.addEventListener('pause', onStopped);
    const playVideo = () => {
      if (cancelled || document.visibilityState !== 'visible') return;
      if (video.paused) video.play().catch(() => setVideoOk(false));
    };

    const kick = () => {
      requestLock();
      playVideo();
    };
    kick();
    const iv = setInterval(kick, 15_000);
    const onVis = () => {
      if (document.visibilityState === 'visible') kick();
    };
    // 画面に触れたとき（ユーザー操作の直後は確実に再生・取得できる）
    document.addEventListener('visibilitychange', onVis);
    document.addEventListener('pointerdown', kick, { passive: true });
    document.addEventListener('touchend', kick, { passive: true });

    return () => {
      cancelled = true;
      clearInterval(iv);
      document.removeEventListener('visibilitychange', onVis);
      document.removeEventListener('pointerdown', kick);
      document.removeEventListener('touchend', kick);
      if (sentinel) sentinel.release().catch(() => {});
      video.removeEventListener('playing', onPlaying);
      video.removeEventListener('pause', onStopped);
      video.pause();
      video.removeAttribute('src');
      video.load();
      video.remove();
    };
  }, [active]);

  return lockOk || videoOk;
}
