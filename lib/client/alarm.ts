/**
 * In-app alarm sound (Web Audio, no audio files) plus vibration.
 *
 * Browsers only allow sound after the user has tapped something, so
 * `unlockAlarm()` must be called from a click handler (e.g. "Mulai" in the
 * simulator or "Aktifkan alarm" on Hari Ini). Push notifications still do the
 * work when the app is closed; this alarm is for when the app is open.
 */
let ctx: AudioContext | null = null;
let timer: ReturnType<typeof setInterval> | null = null;

export function unlockAlarm(): boolean {
  if (typeof window === "undefined") return false;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return false;
  ctx ??= new AC();
  if (ctx.state === "suspended") void ctx.resume();
  return true;
}

export const alarmUnlocked = () => ctx !== null && ctx.state === "running";

function beep(at: number, freq: number, length: number) {
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(0.35, at + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  osc.connect(gain).connect(ctx.destination);
  osc.start(at);
  osc.stop(at + length + 0.05);
}

/** One "ding-dong-ding" phrase, about 1 second long. */
function phrase() {
  if (!ctx) return;
  const t = ctx.currentTime + 0.02;
  beep(t, 880, 0.25);
  beep(t + 0.3, 660, 0.25);
  beep(t + 0.6, 880, 0.35);
  if ("vibrate" in navigator) navigator.vibrate?.([300, 150, 300]);
}

/** Ring until stopAlarm() (and at most `maxSeconds`, so it never rings forever). */
export function startAlarm(maxSeconds = 60) {
  stopAlarm();
  if (!unlockAlarm()) return;
  phrase();
  const startedAt = Date.now();
  timer = setInterval(() => {
    if (Date.now() - startedAt > maxSeconds * 1000) stopAlarm();
    else phrase();
  }, 2000);
}

export function stopAlarm() {
  if (timer) clearInterval(timer);
  timer = null;
  if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.(0);
}
