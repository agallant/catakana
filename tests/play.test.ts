import { afterEach, describe, expect, it, vi } from 'vitest';
import { Store } from '../src/core/store';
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
