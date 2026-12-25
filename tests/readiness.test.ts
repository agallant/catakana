import { describe, expect, it, vi } from 'vitest';
import { addRound, adviceFor, areasOf, skillScore } from '../src/core/readiness';
import { LEVELS, STOPS } from '../src/data/journey';
import { ALL_KANA } from '../src/data/kana';
import { Store } from '../src/core/store';
import { progressScreen } from '../src/screens/progress';
import { dojoScreen } from '../src/screens/dojo';
import { unitsOf } from '../src/core/curriculum';
import type { SrsRecord } from '../src/core/srs';
import type { App } from '../src/ui/app';

const rec = (box: number): SrsRecord => ({ box, due: 0, seen: 1, correct: 1, wrong: 0, last: 0 });
const lessons = (level: string) => Object.fromEntries(STOPS.filter((s) => s.tier === level).map((s) => [s.id, 1]));
const kana = (n: number, box: number) => Object.fromEntries(ALL_KANA.slice(0, n).map((k) => [k.id, rec(box)]));
const hiragana = ALL_KANA.filter((k) => k.script === 'hiragana').map((k) => k.id);

describe('what you know', () => {
  it('splits a level into solid, learning and not met', () => {
    const [hira, kata] = areasOf('Kana', { ...Object.fromEntries(hiragana.slice(0, 10).map((id) => [id, rec(4)])), 'h:ん': rec(1), 'k:ア': { ...rec(5), seen: 0 } });
    expect(hira).toMatchObject({ solid: 10, learning: 1 });
    expect(kata).toMatchObject({ solid: 0, learning: 0 });
  });

  it('has material in every area of every level', () => {
    for (const l of LEVELS) for (const a of areasOf(l, {})) expect(a.total, `${l} ${a.id}`).toBeGreaterThan(10);
  });
});

describe('advice', () => {
  it('points to the next lesson at the start', () => {
    expect(adviceFor('Kana', { stops: {}, srs: {} })).toMatchObject({ kind: 'lessons', done: 0 });
  });
  it('suggests the placement test to someone who knows most of a level with lessons left', () => {
    expect(adviceFor('Kana', { stops: {}, srs: kana(ALL_KANA.length, 3) }).kind).toBe('test');
  });
  it('names the weak area when the lessons are done but it has not stuck', () => {
    expect(adviceFor('Kana', { stops: lessons('Kana'), srs: Object.fromEntries(hiragana.map((id) => [id, rec(4)])) })).toMatchObject({ kind: 'practise', area: { id: 'katakana' } });
  });
  it('says to move up once lessons are done and it has stuck, except after N1', () => {
    expect(adviceFor('Kana', { stops: lessons('Kana'), srs: kana(ALL_KANA.length, 3) })).toEqual({ kind: 'up', to: 'N5' });
  });
});

describe('skills', () => {
  it('follows recent rounds, letting old ones fade', () => {
    let r = addRound(undefined, 0, 10);
    expect(skillScore(r)).toBe(0);
    for (let i = 0; i < 20; i++) r = addRound(r, 10, 10);
    expect(r.total).toBe(60);
    expect(skillScore(r)).toBeGreaterThan(95);
    expect(skillScore(undefined)).toBeNull();
    for (let n = 1; n < 40; n++) {
      let all = addRound(undefined, n, n);
      for (let i = 0; i < 30; i++) all = addRound(all, n, n);
      expect(all.correct).toBeLessThanOrEqual(all.total);
    }
  });

  it('survives saving, and drops entries a damaged save got wrong', () => {
    const m = new Map<string, string>([['catakana.save.v1', JSON.stringify({ v: 1, stops: {}, srs: {}, skills: { 'N5:reading': { correct: 3, total: 4 }, 'N5:writing': 'x', 'N5:speaking': { correct: 9, total: 4 } } })]]);
    const store = new Store({ getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) });
    expect(store.data.skills).toEqual({ 'N5:reading': { correct: 3, total: 4 } });
  });
});

it('the screen moves you up when you are ready', () => {
  const store = new Store({ getItem: () => null, setItem: () => undefined });
  store.update((d) => { d.stops = lessons('Kana'); d.srs = kana(ALL_KANA.length, 4); });
  const go = vi.fn();
  const { el } = progressScreen({ store, go } as unknown as App, []);
  [...el.querySelectorAll('button')].find((b) => b.textContent === 'Move up to N5')!.click();
  expect(store.data.level).toBe('N5');
  expect(go).toHaveBeenCalledWith('map');
});

it('Practise works on the level you are looking at, all of it once you are past it', () => {
  const store = new Store({ getItem: () => null, setItem: () => undefined });
  store.update((d) => { d.level = 'N4'; });
  const go = vi.fn();
  const app = { store, go } as unknown as App;
  const { el } = progressScreen(app, ['Kana']);
  const buttons = [...el.querySelectorAll('button')].filter((b) => b.textContent === 'Practise');
  expect(buttons.length).toBe(5);
  for (const b of buttons) b.click();
  expect(go.mock.calls).toEqual(Array(5).fill(['dojo/Kana']));

  // got past kana with the placement test, so no kana lesson has a star
  const dojo = dojoScreen(app, ['Kana']).el;
  expect(dojo.textContent).toContain('Practising Kana for now');
  go.mockClear();
  dojo.querySelector<HTMLButtonElement>('.game-card')!.click();
  expect(go.mock.calls[0]![0]).toContain(`play/${STOPS[unitsOf('Kana').at(-1)!]!.id}/`);

  const own = dojoScreen(app).el;
  expect(own.textContent).not.toContain('for now');
  go.mockClear();
  own.querySelector<HTMLButtonElement>('.game-card')!.click();
  expect(go.mock.calls[0]![0]).toContain(`play/${STOPS[unitsOf('N4')[0]!]!.id}/`);
});
