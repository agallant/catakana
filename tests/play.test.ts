import { afterEach, describe, expect, it, vi } from 'vitest';
import { Store } from '../src/core/store';
import { CONVERSATIONS } from '../src/data/conversations';
import { sentencesThrough } from '../src/core/sentences';
import { STOPS } from '../src/data/journey';
import { firstStopOfTier } from '../src/core/curriculum';
import type { App } from '../src/ui/app';

const said: string[] = [];
let finishLine: (ok: boolean) => void = () => undefined;
vi.mock('../src/core/audio', async (original) => ({
  ...(await original<typeof import('../src/core/audio')>()),
  speak: (text: string) => {
    said.push(text);
    return new Promise<boolean>((resolve) => { finishLine = resolve; });
  },
}));
const { playScreen } = await import('../src/screens/play');

describe('leaving a game', () => {
  afterEach(() => vi.useRealTimers());

  it('stops a conversation from going on to its next line', async () => {
    vi.useFakeTimers();
    const store = new Store(null);
    const open = () => playScreen({ store, place: 'tokyo', go: () => undefined } as unknown as App, ['tokyo', 'cafe', '1']);
    const lineDone = async (): Promise<void> => {
      finishLine(true);
      await vi.advanceTimersByTimeAsync(1000);
    };
    open();
    await vi.advanceTimersByTimeAsync(1000);
    expect(said).toHaveLength(1);
    await lineDone();
    expect(said).toHaveLength(2); // staying: the conversation goes on

    said.length = 0;
    const screen = open();
    await vi.advanceTimersByTimeAsync(1000);
    expect(said).toHaveLength(1);
    screen.dispose!();
    await lineDone();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(said).toHaveLength(1);
  });
});

describe('when Japanese can’t be spoken', () => {
  afterEach(() => vi.useRealTimers());
  const open = async (game: string, stop: string): Promise<HTMLElement> => {
    vi.useFakeTimers();
    said.length = 0;
    const { el } = playScreen({ store: new Store(null), place: stop, go: () => undefined } as unknown as App, [stop, game, '3']);
    await vi.advanceTimersByTimeAsync(1000);
    expect(said).toHaveLength(1);
    return el;
  };
  const n5 = STOPS[firstStopOfTier('N5')]!.id;

  it('shows the station’s name instead', async () => {
    const el = await open('station', n5);
    expect(el.querySelector('.sign-main')!.textContent).toBe('？？？');
    finishLine(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(said[0]).toContain(el.querySelector('.sign-main')!.textContent);
  });
  it('shows the word to type instead', async () => {
    const el = await open('typing', 'tokyo');
    finishLine(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(el.querySelector('.prompt-romaji')!.textContent).toBe(said[0]);
  });
  it('gives the meaning of the sentence to build instead', async () => {
    const el = await open('train', n5);
    expect(el.querySelector('.big-en')).toBeNull();
    finishLine(false);
    await vi.advanceTimersByTimeAsync(0);
    const meant = sentencesThrough(firstStopOfTier('N5')).filter((s) => s.chunks.join('') === said[0]).map((s) => s.en);
    expect(meant).toContain(el.querySelector('.big-en')!.textContent);
  });
  it('shows a whole conversation at once, and tries again on Replay', async () => {
    const el = await open('cafe', 'tokyo');
    finishLine(false);
    await vi.advanceTimersByTimeAsync(3000);
    expect(said).toHaveLength(1);
    const lines = [...el.querySelectorAll('.convo-line .jp')].map((x) => x.textContent);
    expect(lines).toEqual(CONVERSATIONS.find((c) => c.id === 'greet')!.lines.map((l) => l.jp));
    [...el.querySelectorAll('button')].find((b) => b.textContent!.includes('Replay'))!.click();
    expect(said).toHaveLength(2);
  });
});
