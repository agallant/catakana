import type { StudyLevel } from '../data/journey';

/**
 * The built-in voice: recorded clips for devices that have no Japanese voice of their own. The clips come in one
 * file per study level, fetched the first time something from it is said and then kept for offline use. Devices
 * with a Japanese voice never download any of it.
 */

/** Texts are matched without spaces and punctuation, so "おはよう！" and "おはよう" share a clip. */
export function clipKey(text: string): string {
  return text.replace(/[\s。、！？!?・…「」『』（）()〜～,.]/g, '');
}

/** The pieces a longer text is recorded in: sentences, and the parts of a sentence between commas. */
export function segments(text: string): string[] {
  return text.split(/(?<=[。、！？!?…])/).filter((s) => clipKey(s) !== '');
}

export interface VoiceIndex {
  /** a short silence (MP3, base64) for between sentences */
  pause: string;
  /** each level's file, its size in bytes, and its clips in file order as [text, length] */
  packs: Partial<Record<StudyLevel, { file: string; bytes: number; clips: [string, number][] }>>;
}

export interface Clip {
  level: StudyLevel;
  start: number;
  length: number;
}

export function clipTable(index: VoiceIndex): Map<string, Clip> {
  const out = new Map<string, Clip>();
  for (const [level, pack] of Object.entries(index.packs)) {
    let start = 0;
    for (const [text, length] of pack.clips) {
      out.set(text, { level: level as StudyLevel, start, length });
      start += length;
    }
  }
  return out;
}

/** Cover a text with as few known clips as possible, so よじじゅっぷん can be said as よじ + じゅっぷん. */
function cover(key: string, has: (k: string) => boolean): string[] | null {
  const best: (string[] | null)[] = [[]];
  for (let end = 1; end <= key.length; end++) {
    best[end] = null;
    for (let start = 0; start < end; start++) {
      const before = best[start];
      const part = key.slice(start, end);
      // spelling something out letter by letter isn't saying it
      if (!before || part.length < 2 || !has(part)) continue;
      if (!best[end] || before.length + 1 < best[end]!.length) best[end] = [...before, part];
    }
  }
  const found = best[key.length]!;
  return found && found.length <= 3 ? found : null;
}

/** The clips that say a text, in order (null = pause), or null when some of it was never recorded. */
export function planClips(text: string, has: (k: string) => boolean): (string | null)[] | null {
  const whole = clipKey(text);
  if (!whole) return null;
  if (has(whole)) return [whole];
  const out: (string | null)[] = [];
  for (const s of segments(text)) {
    const key = clipKey(s);
    const parts = has(key) ? [key] : cover(key, has);
    if (!parts) return null;
    if (out.length) out.push(null);
    out.push(...parts);
  }
  return out;
}
