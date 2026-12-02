let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  try {
    if (!sharedCtx) {
      sharedCtx = new AudioContext();
    }
    if (sharedCtx.state === "suspended") {
      sharedCtx.resume().catch(() => {});
    }
    return sharedCtx;
  } catch {
    return null;
  }
}

function playTone(
  freq: number,
  durationSec: number,
  type: OscillatorType = "sine",
  gainPeak = 0.08,
  delaySec = 0
): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime + delaySec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

export const sounds = {
  pomodoroComplete() {
    playTone(587.33, 0.22, "sine", 0.1, 0);
    playTone(783.99, 0.25, "sine", 0.1, 0.22);
    playTone(1046.5, 0.42, "sine", 0.11, 0.45);
  },
  voiceJoin() {
    playTone(440, 0.12, "triangle", 0.06, 0);
    playTone(659.25, 0.18, "triangle", 0.06, 0.1);
  },
  voiceLeave() {
    playTone(523.25, 0.12, "triangle", 0.06, 0);
    playTone(349.23, 0.18, "triangle", 0.06, 0.1);
  },
  chatPing() {
    playTone(880, 0.11, "sine", 0.045, 0);
  },
};
