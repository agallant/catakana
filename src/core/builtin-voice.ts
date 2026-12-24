import type { StudyLevel } from '../data/journey';
import files from '../data/voice-files.json';
import { clipTable, planClips, type Clip, type VoiceIndex } from './voicepack';

/**
 * Plays the built-in voice. Its files are downloaded only when a device without a Japanese voice (or a player who
 * chose the built-in one) needs them, and kept in Cache Storage so they work offline afterwards.
 */

const CACHE = 'catakana-voice';
/** The clips were recorded at this pace; asking for the same pace plays them unchanged. */
const RECORDED_RATE = 0.9;
/** Don't keep a game waiting longer than this for a download; it carries on in the background. */
const PATIENCE_MS = 8000;

const base = (): string => new URL(`${import.meta.env.BASE_URL}voice/`, location.href).href;

export const allPackBytes = (): number => Object.values(files.bytes).reduce((a, b) => a + b, 0);

async function openCache(): Promise<Cache | null> {
  try {
    return await caches.open(CACHE);
  } catch {
    return null; // private browsing or no Cache Storage: works online only
  }
}

async function load(file: string): Promise<Response> {
  const url = base() + file;
  const cache = await openCache();
  const kept = await cache?.match(url);
  if (kept) return kept;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${file}: ${res.status}`);
  try {
    await cache?.put(url, res.clone());
  } catch {
    /* storage full: play it anyway */
  }
  return res;
}

/** Keep one successful load; let a failed one be tried again. */
function once<T>(slot: Map<string, Promise<T>>, key: string, make: () => Promise<T>): Promise<T> {
  let p = slot.get(key);
  if (!p) {
    p = make();
    slot.set(key, p);
    p.catch(() => slot.delete(key));
  }
  return p;
}

interface Loaded {
  index: VoiceIndex;
  table: Map<string, Clip>;
  pause: Uint8Array<ArrayBuffer>;
}

const indexes = new Map<string, Promise<Loaded>>();
const packs = new Map<string, Promise<ArrayBuffer>>();

function loadIndex(): Promise<Loaded> {
  return once(indexes, files.index, async () => {
    const index = (await (await load(files.index)).json()) as VoiceIndex;
    void forgetOldFiles(index);
    return { index, table: clipTable(index), pause: Uint8Array.from(atob(index.pause), (c) => c.charCodeAt(0)) };
  });
}

function loadPack(index: VoiceIndex, level: StudyLevel): Promise<ArrayBuffer> {
  const file = index.packs[level]!.file;
  return once(packs, file, async () => (await load(file)).arrayBuffer());
}

/** After an update the file names change; drop this copy of the app's old ones (previews keep their own). */
async function forgetOldFiles(index: VoiceIndex): Promise<void> {
  const cache = await openCache();
  if (!cache) return;
  const current = new Set([files.index, ...Object.values(index.packs).map((p) => p.file)].map((f) => base() + f));
  for (const req of await cache.keys()) if (req.url.startsWith(base()) && !current.has(req.url)) await cache.delete(req);
}

/** Download a level's clips ahead of time. Resolves true only when they are kept on the device. */
export async function prepareVoice(level: StudyLevel): Promise<boolean> {
  try {
    const { index } = await loadIndex();
    await loadPack(index, level);
    const cache = await openCache();
    let kept = true;
    for (const [slot, file] of [[indexes, files.index], [packs, index.packs[level]!.file]] as const) {
      if (await cache?.match(base() + file)) continue;
      // playable now, but there was no room to keep it: a retry has to fetch it again
      slot.delete(file);
      kept = false;
    }
    return kept;
  } catch {
    return false;
  }
}

/** One MP3 that says the text, or null when it was never recorded. */
async function render(text: string): Promise<Blob | null> {
  const { index, table, pause } = await loadIndex();
  const plan = planClips(text, (k) => table.has(k));
  if (!plan) return null;
  const parts: BlobPart[] = [];
  for (const key of plan) {
    if (key === null) {
      parts.push(pause);
      continue;
    }
    const clip = table.get(key)!;
    parts.push((await loadPack(index, clip.level)).slice(clip.start, clip.start + clip.length));
  }
  return new Blob(parts, { type: 'audio/mpeg' });
}

let player: HTMLAudioElement | null = null;
let turn = 0;
let endCurrent: (() => void) | null = null;

/** iOS only lets a player start by itself after it has played once during a tap. */
export function unlockVoice(): void {
  if (player) return;
  player = new Audio();
  player.src = silence();
  Promise.resolve(player.play()).catch(() => undefined);
}

function silence(): string {
  const samples = 800;
  const wav = new Uint8Array(44 + samples).fill(128, 44);
  const v = new DataView(wav.buffer);
  const word = (at: number, s: string): void => { for (let i = 0; i < 4; i++) wav[at + i] = s.charCodeAt(i); };
  word(0, 'RIFF');
  v.setUint32(4, 36 + samples, true);
  word(8, 'WAVE');
  word(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, 8000, true);
  v.setUint32(28, 8000, true);
  v.setUint16(32, 1, true);
  v.setUint16(34, 8, true); // 8 bits, where 128 is silence
  word(36, 'data');
  v.setUint32(40, samples, true);
  return `data:audio/wav;base64,${btoa(String.fromCharCode(...wav))}`;
}

export function stopVoice(): void {
  turn++;
  player?.pause();
  endCurrent?.();
}

/** Say a text. Resolves true when it has been said (or was interrupted), false when it couldn't be. */
export async function sayBuiltin(text: string, rate: number, onStart: () => void): Promise<boolean> {
  stopVoice();
  const mine = turn;
  let blob: Blob | null;
  try {
    const late = new Promise<never>((_, no) => setTimeout(() => no(new Error('slow')), PATIENCE_MS));
    blob = await Promise.race([render(text), late]);
  } catch {
    return false;
  }
  if (mine !== turn) return true;
  if (!blob) return false;
  const el = (player ??= new Audio());
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise<boolean>((resolve) => {
      endCurrent = () => resolve(true);
      el.onended = () => resolve(true);
      el.onerror = () => resolve(false);
      el.src = url;
      el.playbackRate = Math.min(1.6, Math.max(0.5, rate / RECORDED_RATE));
      onStart();
      Promise.resolve(el.play()).catch(() => resolve(mine !== turn));
    });
  } finally {
    if (mine === turn) endCurrent = null;
    // an interrupted player may still be opening the clip, and a revoked URL would be a failed request
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
}
