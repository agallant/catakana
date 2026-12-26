/** Sound effects synthesised with WebAudio (no asset downloads) + Japanese speech. */
import { sayBuiltin, stopVoice, unlockVoice } from './builtin-voice';

let ctx: AudioContext | null = null;
let enabled = true;
let speechOn = true;
let rate = 0.85;
let preferBuiltin = false;

export function configureAudio(opts: { sound: boolean; speech: boolean; rate: number; builtinVoice: boolean }): void {
  enabled = opts.sound;
  if (speechOn && !opts.speech) cancelSpeech();
  speechOn = opts.speech;
  rate = opts.rate;
  preferBuiltin = opts.builtinVoice;
}

/** The shared AudioContext, created on first use. Music uses it too, whether or not sound effects are on. */
export function audioContext(): AudioContext | null {
  try {
    if (!ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      ctx = new Ctor();
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function ac(): AudioContext | null {
  return enabled ? audioContext() : null;
}

const speakingListeners = new Set<(on: boolean) => void>();

/** Called with true when the Japanese voice starts talking and false when it stops (the music ducks under it). */
export function onSpeaking(cb: (on: boolean) => void): void {
  speakingListeners.add(cb);
}

let talking = 0;

/** Counts overlapping utterances, so a cancelled one ending late doesn't end the next one's ducking. */
function speaking(on: boolean): void {
  const was = talking > 0;
  talking = Math.max(0, talking + (on ? 1 : -1));
  if (was !== talking > 0) for (const cb of speakingListeners) cb(talking > 0);
}

function tone(freq: number, start: number, dur: number, type: OscillatorType = 'sine', gain = 0.15, endFreq?: number): void {
  const c = ac();
  if (!c) return;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  const t0 = c.currentTime + start;
  o.frequency.setValueAtTime(freq, t0);
  if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(c.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.05);
}

/** Pentatonic scale (C major pentatonic) used for cheerful, never-clashing melodies. */
const PENTA = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51, 1567.98];

function melody(notes: [number, number, number?][], type: OscillatorType = 'triangle', gain = 0.1): void {
  // [frequency, start, duration]
  for (const [f, start, dur = 0.18] of notes) tone(f, start, dur, type, gain);
}

export type TransportSound = 'plane' | 'train' | 'shinkansen' | 'bus' | 'ferry';

export const sfx = {
  /** Rises a little with each answer in a row, so streaks feel good. */
  correct(streak = 0): void {
    const step = Math.min(streak, 6);
    const a = PENTA[step % PENTA.length]!;
    const b = PENTA[Math.min(step + 2, PENTA.length - 1)]!;
    tone(a, 0, 0.12, 'triangle');
    tone(b, 0.1, 0.18, 'triangle');
  },
  wrong(): void {
    tone(220, 0, 0.22, 'sawtooth', 0.08, 150);
  },
  meow(): void {
    tone(520, 0, 0.35, 'triangle', 0.12, 900);
    tone(900, 0.3, 0.3, 'triangle', 0.1, 560);
  },
  purr(): void {
    for (let i = 0; i < 8; i++) tone(70 + (i % 2) * 8, i * 0.07, 0.07, 'sawtooth', 0.05);
  },
  win(): void {
    [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.12, 0.2, 'triangle', 0.14));
  },
  /** Achievement / quest unlock: a bright arpeggio landing on a chord. */
  fanfare(): void {
    melody([[PENTA[0]!, 0, 0.12], [PENTA[2]!, 0.1, 0.12], [PENTA[3]!, 0.2, 0.12], [PENTA[5]!, 0.3, 0.45]], 'triangle', 0.12);
    tone(PENTA[2]!, 0.3, 0.45, 'sine', 0.06);
    tone(PENTA[3]!, 0.3, 0.45, 'sine', 0.06);
  },
  tap(): void {
    tone(660, 0, 0.05, 'triangle', 0.05);
  },
  coin(): void {
    tone(988, 0, 0.07, 'square', 0.05);
    tone(1319, 0.07, 0.18, 'square', 0.05);
  },
  /** A rubber eki stamp pressed onto paper: a soft low thump. */
  stamp(): void {
    tone(140, 0, 0.12, 'sine', 0.25, 60);
    tone(900, 0, 0.03, 'square', 0.03);
  },
  /** Departure jingles, in the spirit of Japan's station melodies (original tunes). */
  depart(kind: TransportSound): void {
    const p = PENTA;
    switch (kind) {
      case 'train':
        melody([[p[2]!, 0, 0.16], [p[4]!, 0.16, 0.16], [p[3]!, 0.32, 0.16], [p[5]!, 0.48, 0.16], [p[4]!, 0.64, 0.16], [p[2]!, 0.8, 0.16], [p[3]!, 0.96, 0.4]], 'sine', 0.1);
        break;
      case 'shinkansen':
        // the classic two-tone "pin-pon" before an announcement, then a rising phrase
        tone(p[7]!, 0, 0.35, 'sine', 0.1);
        tone(p[5]!, 0.3, 0.5, 'sine', 0.1);
        melody([[p[0]!, 0.9], [p[2]!, 1.05], [p[3]!, 1.2], [p[5]!, 1.35, 0.4]], 'triangle', 0.08);
        break;
      case 'bus':
        tone(1318.5, 0, 0.25, 'sine', 0.1);
        tone(1318.5, 0.3, 0.35, 'sine', 0.1);
        break;
      case 'ferry':
        tone(110, 0, 1.1, 'sawtooth', 0.06);
        tone(165, 0, 1.1, 'sine', 0.05);
        break;
      case 'plane':
        melody([[p[5]!, 0, 0.3], [p[3]!, 0.3, 0.3], [p[0]!, 0.6, 0.5]], 'sine', 0.09);
        break;
    }
  },
};

function synth(): SpeechSynthesis | null {
  return typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;
}

let jaVoice: SpeechSynthesisVoice | null = null;
/** the device lists a Japanese voice but failed to use it (some list voices they haven't downloaded) */
let deviceVoiceBroken = false;

function pickVoice(): SpeechSynthesisVoice | null {
  if (jaVoice) return jaVoice;
  const ja = (synth()?.getVoices() ?? []).filter((v) => v.lang.toLowerCase().startsWith('ja'));
  jaVoice = ja.find((v) => v.localService) ?? ja[0] ?? null;
  return jaVoice;
}

/** Whether the device has a Japanese voice of its own (voices may load a moment after the app does). */
export function hasDeviceVoice(): boolean {
  return pickVoice() !== null && !deviceVoiceBroken;
}

/** Whether the app would speak with its built-in voice right now. */
export function usesBuiltin(): boolean {
  return preferBuiltin || !hasDeviceVoice();
}

/** Browsers may list their voices late; give them a moment before deciding there is no Japanese one. */
let voicesReady: Promise<void> | null = null;
function waitForVoices(): Promise<void> {
  const s = synth();
  if (!s || s.getVoices().length > 0) return Promise.resolve();
  return (voicesReady ??= new Promise((resolve) => {
    s.addEventListener?.('voiceschanged', () => resolve(), { once: true });
    setTimeout(resolve, 1000);
  }));
}

let utterance = 0;

/** Stop talking, and drop anything still waiting to be said (a recording may be downloading). */
export function cancelSpeech(): void {
  utterance++;
  synth()?.cancel?.();
  stopVoice();
}

const failureListeners = new Set<() => void>();

/** Called when something should have been said but couldn't be (not when speech is turned off). */
export function onSpeechFailed(cb: () => void): void {
  failureListeners.add(cb);
}

/**
 * Speak Japanese text. Resolves when finished: true if it was said, false if it couldn't be. The app then shows a
 * notice, unless the caller shows a message of its own (`quiet`).
 */
export async function speak(text: string, opts: { rate?: number; pitch?: number; quiet?: boolean } = {}): Promise<boolean> {
  if (!speechOn) return false;
  const failed = (): false => {
    if (!opts.quiet) failureListeners.forEach((cb) => cb());
    return false;
  };
  cancelSpeech();
  const mine = utterance;
  if (!preferBuiltin && !hasDeviceVoice()) await waitForVoices();
  if (mine !== utterance) return true;
  const pace = opts.rate ?? rate;
  if (!usesBuiltin()) {
    const outcome = await speakOnDevice(text, pace, opts.pitch);
    if (outcome === 'said' || mine !== utterance) return true;
    if (outcome === 'blocked') return failed();
    if (outcome === 'broken') deviceVoiceBroken = true;
    synth()?.cancel?.(); // it mustn't start after all, over the built-in voice
  }
  let started = false;
  const ok = await sayBuiltin(text, pace, () => {
    started = true;
    speaking(true);
  });
  if (started) speaking(false);
  if (mine !== utterance) return true;
  // with neither voice working (offline, say), let the device's one try again next time
  if (ok) return true;
  deviceVoiceBroken = false;
  return failed();
}

/**
 * How an attempt with the device's voice ended. "broken" means that voice can't be used, "failed" that it
 * couldn't say this one (some need a network), and "blocked" that no sound may play now, whichever voice speaks.
 */
type Outcome = 'said' | 'broken' | 'failed' | 'blocked';

function outcomeOf(error: string): Outcome {
  if (error === 'canceled' || error === 'interrupted') return 'said';
  if (['not-allowed', 'audio-busy', 'audio-hardware'].includes(error)) return 'blocked';
  return ['language-unavailable', 'voice-unavailable', 'synthesis-unavailable', 'synthesis-failed'].includes(error) ? 'broken' : 'failed';
}

function speakOnDevice(text: string, pace: number, pitch?: number): Promise<Outcome> {
  return new Promise((resolve) => {
    let done = false;
    let started = false;
    const finish = (outcome: Outcome): void => {
      if (done) return;
      done = true;
      speaking(false);
      resolve(outcome);
    };
    speaking(true);
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'ja-JP';
      u.rate = pace;
      if (pitch !== undefined) u.pitch = pitch;
      u.voice = pickVoice();
      u.onstart = () => {
        started = true;
        // Some browsers never fire end; don't hang the UI (allow ~0.25s per character, at normal speed).
        setTimeout(() => finish('said'), Math.max(4000, (text.length * 250) / pace));
      };
      u.onend = () => finish('said');
      u.onerror = (e) => finish(outcomeOf(e.error));
      window.speechSynthesis.speak(u);
      // Some voices are listed but silently never start.
      setTimeout(() => { if (!started) finish('broken'); }, 4000);
    } catch {
      finish('broken');
    }
  });
}

if (typeof window !== 'undefined') {
  synth()?.addEventListener?.('voiceschanged', () => {
    jaVoice = null;
    deviceVoiceBroken = false; // a voice may have been installed: worth another try
  });
  const unlock = (): void => {
    if (speechOn && usesBuiltin()) unlockVoice();
  };
  for (const e of ['touchend', 'click', 'keydown']) window.addEventListener(e, unlock, { capture: true, passive: true });
}
