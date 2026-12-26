import { readFileSync, readdirSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import files from '../src/data/voice-files.json';
import { clipKey, clipTable, planClips, segments, type VoiceIndex } from '../src/core/voicepack';
import { voiceTexts } from '../scripts/voice/texts';
import { LEVELS, STOPS } from '../src/data/journey';
import { CONVERSATIONS } from '../src/data/conversations';
import { STORIES } from '../src/data/stories';
import { dayReadings, monthReading, timeReadings } from '../src/data/time';
import { readingOf } from '../src/core/furigana';

const DIR = 'public/voice';
const index = JSON.parse(readFileSync(`${DIR}/${files.index}`, 'utf8')) as VoiceIndex;
const table = clipTable(index);
const has = (k: string) => table.has(k);

describe('looking up recordings', () => {
  const some = (...keys: string[]) => (k: string) => keys.includes(k);
  it('ignores spaces and punctuation', () => {
    expect(clipKey('わたしは ねこです。')).toBe('わたしはねこです');
    expect(planClips('おはよう！', some('おはよう'))).toEqual(['おはよう']);
  });
  it('says longer texts sentence by sentence, with a pause between', () => {
    expect(segments('はい、そうです。では また！')).toEqual(['はい、', 'そうです。', 'では また！']);
    expect(planClips('はい。いいえ。', some('はい', 'いいえ'))).toEqual(['はい', null, 'いいえ']);
  });
  it('joins an hour and minutes, with no pause', () => {
    expect(planClips('よじじゅっぷん', some('よじ', 'じゅっぷん'))).toEqual(['よじ', 'じゅっぷん']);
  });
  it('gives up rather than leave something out or spell it letter by letter', () => {
    expect(planClips('ねこです', some('ねこ'))).toBeNull();
    expect(planClips('ねこ', some('ね', 'こ'))).toBeNull();
    expect(planClips('？', some())).toBeNull();
  });
});

describe('the recordings', () => {
  it('cover everything the app says (else re-record: scripts/voice/README.md)', () => {
    expect(voiceTexts().filter((t) => !has(t.key)).map((t) => t.kana)).toEqual([]);
  });
  it('hold nothing the app no longer says', () => {
    const said = new Set(voiceTexts().map((t) => t.key));
    expect([...table.keys()].filter((k) => !said.has(k))).toEqual([]);
  });
  it('can say every clock time, date, announcement, conversation and story', () => {
    const texts = [
      ...Array.from({ length: 12 * 60 }, (_, i) => timeReadings(1 + Math.floor(i / 60), i % 60)[0]!),
      ...Array.from({ length: 12 * 31 }, (_, i) => monthReading(1 + Math.floor(i / 31)) + dayReadings((i % 31) + 1)[0]!),
      ...STOPS.map((s) => `まもなく、${s.reading}です。`),
      ...CONVERSATIONS.flatMap((c) => c.lines.map((l) => l.jp)),
      ...STORIES.map((s) => s.text.map(readingOf).join('。')),
    ];
    expect(texts.filter((t) => !planClips(t, has))).toEqual([]);
  });
  it('match the index: every file is there, whole, and each clip starts like an MP3', () => {
    expect(Object.keys(index.packs)).toEqual(LEVELS);
    const listed = [files.index, ...Object.values(index.packs).map((p) => p.file)];
    expect(readdirSync(DIR).filter((f) => f !== 'LICENSE.txt').sort()).toEqual(listed.sort());
    for (const [level, pack] of Object.entries(index.packs)) {
      const data = readFileSync(`${DIR}/${pack.file}`);
      expect(data.length).toBe(pack.bytes);
      expect(files.bytes[level as keyof typeof files.bytes]).toBe(pack.bytes);
      let at = 0;
      for (const [, length] of pack.clips) {
        if (data[at] !== 0xff || (data[at + 1]! & 0xe0) !== 0xe0) throw new Error(`${pack.file}: no MP3 frame at ${at}`);
        at += length;
      }
      expect(at).toBe(data.length);
    }
  });
});

describe('speaking', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
    vi.restoreAllMocks();
  });

  class Utterance {
    lang = '';
    onstart = () => undefined;
    onend = () => undefined;
    onerror = (_: { error: string }) => undefined;
    constructor(public text: string) {}
  }
  /** browsers list their voices a moment after the page asks */
  let voicesChanged: () => void = () => undefined;
  const setUp = async (lang: string | null, act: (u: Utterance) => void = (u) => u.onend(), builtinVoice = false) => {
    const said: string[] = [];
    const voices = lang ? [{ lang, localService: true }] : [];
    const cancel = vi.fn();
    vi.stubGlobal('speechSynthesis', { getVoices: () => voices, cancel, addEventListener: (_: string, f: () => void) => { voicesChanged = f; setTimeout(f); }, speak: (u: Utterance) => { said.push(u.text); act(u); } });
    vi.stubGlobal('SpeechSynthesisUtterance', Utterance);
    const builtin = vi.fn((_text: string, _rate: number, start: () => void) => { start(); return Promise.resolve(true); });
    const stop = vi.fn();
    vi.doMock('../src/core/builtin-voice', () => ({ sayBuiltin: builtin, stopVoice: stop, unlockVoice: () => undefined }));
    const audio = await import('../src/core/audio');
    audio.configureAudio({ sound: false, speech: true, rate: 0.85, builtinVoice });
    return { audio, said, builtin, stop, voices, cancel };
  };

  it('uses the device’s Japanese voice when there is one', async () => {
    const { audio, said, builtin } = await setUp('ja-JP');
    expect(await audio.speak('ねこ')).toBe(true);
    expect(said).toEqual(['ねこ']);
    expect(builtin).not.toHaveBeenCalled();
  });
  it('uses the built-in voice when the device has none, or the player prefers it', async () => {
    for (const [lang, prefer] of [['en-US', false], [null, false], ['ja-JP', true]] as const) {
      const { audio, said, builtin } = await setUp(lang, undefined, prefer);
      const ducks: boolean[] = [];
      audio.onSpeaking((on) => ducks.push(on));
      expect(await audio.speak('ねこ')).toBe(true);
      expect(said).toEqual([]);
      expect(builtin).toHaveBeenCalledOnce();
      expect(ducks).toEqual([true, false]);
      vi.resetModules();
    }
  });
  it('switches to the built-in voice when the device’s one turns out not to work', async () => {
    const { audio, said, builtin } = await setUp('ja-JP', (u) => u.onerror({ error: 'voice-unavailable' }));
    await audio.speak('ねこ');
    await audio.speak('いぬ');
    expect(said).toEqual(['ねこ']);
    expect(builtin.mock.calls.map((c) => c[0])).toEqual(['ねこ', 'いぬ']);
  });
  it('goes back to the device’s voice when the built-in one can’t be loaded either', async () => {
    let works = false;
    const { audio, said, builtin } = await setUp('ja-JP', (u) => (works ? u.onend() : u.onerror({ error: 'synthesis-failed' })));
    builtin.mockResolvedValue(false);
    expect(await audio.speak('ねこ')).toBe(false);
    works = true;
    expect(await audio.speak('ねこ')).toBe(true);
    expect(said).toEqual(['ねこ', 'ねこ']);
  });
  it('says it with the built-in voice when the device’s one fails just this once, and tries the device’s again', async () => {
    const { audio, said, builtin } = await setUp('ja-JP', (u) => u.onerror({ error: 'network' }));
    expect(await audio.speak('ねこ')).toBe(true);
    expect(builtin).toHaveBeenCalledOnce();
    await audio.speak('いぬ');
    expect(said).toEqual(['ねこ', 'いぬ']);
  });
  it('switches when the device’s voice never starts, but not when it only never says that it ended', async () => {
    let starts = false;
    const { audio, said, builtin, cancel } = await setUp('ja-JP', (u) => { if (starts) setTimeout(() => u.onstart(), 3500); });
    vi.useFakeTimers();
    try {
      starts = true;
      let line = audio.speak('ねこ');
      const done = vi.fn();
      void line.then(done);
      // the time allowed for speaking counts from when it starts
      await vi.advanceTimersByTimeAsync(7000);
      expect(done).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1000);
      expect(await line).toBe(true);
      expect(builtin).not.toHaveBeenCalled();
      starts = false;
      line = audio.speak('ねこ');
      cancel.mockClear();
      await vi.advanceTimersByTimeAsync(5000);
      expect(await line).toBe(true);
      expect(builtin).toHaveBeenCalledOnce();
      // or both voices might be heard at once
      expect(cancel).toHaveBeenCalledOnce();
      expect(cancel).toHaveBeenCalledBefore(builtin);
      await audio.speak('いぬ');
      expect(said).toEqual(['ねこ', 'ねこ']);
    } finally {
      vi.useRealTimers();
    }
  });
  it('allows slow speech more time', async () => {
    const { audio } = await setUp('ja-JP', (u) => u.onstart());
    vi.useFakeTimers();
    try {
      const done = vi.fn();
      const line = audio.speak('ね'.repeat(20), { rate: 0.5 }).then(done);
      await vi.advanceTimersByTimeAsync(9900);
      expect(done).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(200);
      await line;
      expect(done).toHaveBeenCalledWith(true);
    } finally {
      vi.useRealTimers();
    }
  });
  it('reports it when the browser allows no sound', async () => {
    const { audio, builtin } = await setUp('ja-JP', (u) => u.onerror({ error: 'not-allowed' }));
    expect(await audio.speak('ねこ')).toBe(false);
    expect(builtin).not.toHaveBeenCalled();
    expect(audio.hasDeviceVoice()).toBe(true);
  });
  it('tries the device’s voice again when its voices change', async () => {
    const { audio } = await setUp('ja-JP', (u) => u.onerror({ error: 'voice-unavailable' }));
    await audio.speak('ねこ');
    expect(audio.hasDeviceVoice()).toBe(false);
    voicesChanged();
    expect(audio.hasDeviceVoice()).toBe(true);
  });
  it('waits a moment for a device voice that is listed late', async () => {
    const { audio, said, builtin, voices } = await setUp(null);
    const done = audio.speak('ねこ');
    voices.push({ lang: 'ja-JP', localService: true });
    expect(await done).toBe(true);
    expect(said).toEqual(['ねこ']);
    expect(builtin).not.toHaveBeenCalled();
  });
  it('drops what is still loading when speech is turned off or the screen changes, but not for other settings', async () => {
    const settings = { sound: false, speech: true, rate: 0.85, builtinVoice: true };
    const { audio, builtin, stop } = await setUp(null, undefined, true);
    for (const cancel of [() => audio.configureAudio({ ...settings, speech: false }), () => audio.cancelSpeech()]) {
      audio.configureAudio(settings);
      let fail: (ok: boolean) => void = () => undefined;
      builtin.mockImplementationOnce(() => new Promise((resolve) => { fail = resolve; }));
      const line = audio.speak('ねこ');
      await vi.waitFor(() => expect(builtin).toHaveBeenCalled());
      stop.mockClear();
      audio.configureAudio({ ...settings, rate: 1 });
      expect(stop).not.toHaveBeenCalled();
      cancel();
      expect(stop).toHaveBeenCalledOnce();
      // it was dropped, so the late result is not a failure to report
      fail(false);
      expect(await line).toBe(true);
      builtin.mockClear();
    }
  });
  it('doesn’t call an interrupted attempt a failure', async () => {
    const { audio, builtin } = await setUp(null);
    let fail: (ok: boolean) => void = () => undefined;
    builtin.mockImplementationOnce(() => new Promise((resolve) => { fail = resolve; }));
    const first = audio.speak('ねこ');
    await vi.waitFor(() => expect(builtin).toHaveBeenCalledOnce());
    expect(await audio.speak('いぬ')).toBe(true);
    fail(false);
    expect(await first).toBe(true);
  });
  it('tells the app when something couldn’t be said, unless asked not to or speech is off', async () => {
    const { audio, builtin } = await setUp(null, undefined, true);
    const notice = vi.fn();
    audio.onSpeechFailed(notice);
    await audio.speak('ねこ');
    expect(notice).not.toHaveBeenCalled();
    builtin.mockResolvedValue(false);
    await audio.speak('ねこ', { quiet: true });
    expect(notice).not.toHaveBeenCalled();
    await audio.speak('ねこ');
    expect(notice).toHaveBeenCalledOnce();
    audio.configureAudio({ sound: false, speech: false, rate: 1, builtinVoice: true });
    await audio.speak('ねこ');
    expect(notice).toHaveBeenCalledOnce();
  });
  it('says nothing when speech is off', async () => {
    const { audio, builtin } = await setUp(null);
    audio.configureAudio({ sound: false, speech: false, rate: 1, builtinVoice: true });
    expect(await audio.speak('ねこ')).toBe(false);
    expect(builtin).not.toHaveBeenCalled();
  });
});

describe('playing a recording', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
    vi.restoreAllMocks();
  });

  it('doesn’t start one that finishes loading after it was cancelled', async () => {
    const play = vi.fn();
    vi.stubGlobal('Audio', class {
      onended = () => undefined;
      pause = () => undefined;
      play = () => { play(); setTimeout(() => this.onended()); return Promise.resolve(); };
    });
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:clip', revokeObjectURL: () => undefined }));
    let hold: Promise<void> = Promise.resolve();
    const asked = vi.fn();
    vi.stubGlobal('fetch', async (u: string) => {
      asked();
      await hold;
      return new Response(readFileSync(`${DIR}/${u.split('/').pop()!}`));
    });
    vi.doUnmock('../src/core/builtin-voice');
    const { sayBuiltin, stopVoice } = await import('../src/core/builtin-voice');
    expect(await sayBuiltin('こんにちは', 0.9, () => undefined)).toBe(true);
    expect(play).toHaveBeenCalledOnce();

    let release: () => void = () => undefined;
    hold = new Promise((resolve) => { release = resolve; });
    asked.mockClear();
    // a word from a level that isn't loaded yet
    const line = sayBuiltin(index.packs.N1!.clips[0]![0], 0.9, () => undefined);
    await vi.waitFor(() => expect(asked).toHaveBeenCalled());
    stopVoice();
    release();
    expect(await line).toBe(true);
    expect(play).toHaveBeenCalledOnce();
  });
});

describe('downloading for offline', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('is only done when the device had room to keep the files', async () => {
    const kept = new Map<string, Response>();
    let room = false;
    vi.stubGlobal('caches', {
      open: () => Promise.resolve({
        match: (u: string) => Promise.resolve(kept.get(u)?.clone()),
        put: (u: string, res: Response) => (room ? Promise.resolve(void kept.set(u, res)) : Promise.reject(new Error('full'))),
        keys: () => Promise.resolve([]),
      }),
    });
    vi.stubGlobal('fetch', (u: string) => Promise.resolve(new Response(readFileSync(`${DIR}/${u.split('/').pop()!}`))));
    vi.doUnmock('../src/core/builtin-voice');
    const { prepareVoice } = await import('../src/core/builtin-voice');
    expect(await prepareVoice('N5')).toBe(false);
    room = true;
    expect(await prepareVoice('N5')).toBe(true);
    expect(kept.size).toBe(2);
  });
});
