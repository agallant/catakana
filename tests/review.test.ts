import { describe, expect, it, vi } from 'vitest';
import { REVIEW_SIZE, dueIds, nextDue, reviewQuestion, reviewSession, sameGloss } from '../src/core/review';
import { reviewScreen, whenDue } from '../src/screens/review';
import { Store } from '../src/core/store';
import { ALL_KANA } from '../src/data/kana';
import { ALL_WORDS } from '../src/data/vocab';
import { KANJI } from '../src/data/kanji';
import { PARTICLES } from '../src/data/particles';
import { keigoRounds } from '../src/data/keigo';
import { ONOMATOPOEIA } from '../src/data/onomatopoeia';
import { COUNTERS } from '../src/data/counters';
import { SCENES } from '../src/data/roleplay';
import { PHRASES } from '../src/data/phrases';
import { STOPS } from '../src/data/journey';
import { ADJECTIVES, ADJ_FORM_LABEL } from '../src/core/adjectives';
import { FORM_LABEL, isVerbEntry } from '../src/core/conjugate';
import { DURATION_MAX, DURATION_UNITS } from '../src/data/time';
import { sentencesThrough } from '../src/core/sentences';
import type { SrsRecord } from '../src/core/srs';
import type { App } from '../src/ui/app';

const HOUR = 3_600_000;
const rec = (due: number, box = 1): SrsRecord => ({ box, due, seen: 1, correct: 1, wrong: 0, last: 0 });
const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

/** every record id each game can write */
const IDS: Record<string, string[]> = {
  kana: ALL_KANA.map((k) => k.id),
  words: ALL_WORDS.map((w) => w.id),
  kanji: KANJI.map((k) => `kj:${k.char}`),
  bento: ALL_WORDS.filter((w) => /^[一-鿿]{2,3}$/.test(w.kanji ?? '')).map((w) => `bento:${w.id}`),
  particles: PARTICLES.map((p) => `particle:${p.id}`),
  keigo: keigoRounds().map((r) => r.id),
  onomatopoeia: ONOMATOPOEIA.map((o) => `ono:${o.id}`),
  counting: COUNTERS.flatMap((c) => range(10).map((n) => `count:${c.id}:${n}`)),
  verbs: ALL_WORDS.filter((w) => isVerbEntry(w.reading, w.en)).flatMap((w) => Object.keys(FORM_LABEL).map((f) => `conj:${w.reading}:${f}`)),
  adjectives: ADJECTIVES.flatMap((a) => Object.keys(ADJ_FORM_LABEL).map((f) => `adj:${a.reading}:${f}`)),
  times: range(12).flatMap((h) => Array.from({ length: 60 }, (_, m) => `time:${h}:${m}`)),
  dates: range(12).flatMap((m) => range(28).map((d) => `date:${m}:${d}`)),
  durations: DURATION_UNITS.flatMap((u) => range(DURATION_MAX[u]).map((n) => `dur:${u}:${n}`)),
  sentences: sentencesThrough(STOPS.length - 1).map((s) => s.id),
  phrases: PHRASES.map((p) => p.id),
  stations: STOPS.map((s) => `st:${s.id}`),
  roleplay: SCENES.flatMap((s) => s.turns.map((_, i) => `rp:${s.id}:${i}`)),
};

describe('review questions', () => {
  it.each(Object.entries(IDS))('can ask about everything in %s', (_, ids) => {
    expect(ids.length).toBeGreaterThan(0);
    const bad = ids.filter((id) => {
      const q = reviewQuestion(id);
      return !q || q.choices.length < 3 || new Set(q.choices).size !== q.choices.length || !q.choices[q.answer] || !q.prompt || !q.why || !q.say || /undefined|NaN/.test(JSON.stringify(q));
    });
    expect(bad).toEqual([]);
  });

  it('never offers another meaning of the same spelling as a wrong answer', () => {
    const flower = ALL_WORDS.find((w) => w.reading === 'はな' && w.en === 'flower')!;
    for (let i = 0; i < 50; i++) expect(reviewQuestion(flower.id)!.choices).not.toContain('nose');
  });

  it('never offers a kanji meaning that shares a translation as a wrong answer', () => {
    const bad = KANJI.flatMap((k) => range(20).map((n) => ({ k, q: reviewQuestion(`kj:${k.char}`, new Set(), () => (n % 20) / 41)! })))
      .filter(({ q }) => q.ask.includes('mean'))
      .flatMap(({ k, q }) => q.choices.filter((c, i) => i !== q.answer && sameGloss(c, k.meaning)).map((c) => `${k.char}: ${c}`));
    expect(bad).toEqual([]);
    expect(sameGloss('history', 'history / career')).toBe(true);
  });

  it('shows a word in kanji, with its reading, once the kanji are known', () => {
    const w = ALL_WORDS.find((x) => x.kanji === '電車')!;
    expect(reviewQuestion(w.id)!.prompt).toBe(w.reading);
    expect(reviewQuestion(w.id, new Set(['kj:電', 'kj:車']))!.prompt).toBe(`{電車|${w.reading}}`);
  });

  it('ignores ids it does not know', () => {
    for (const id of ['', 'nope', 'kj:x', 'count:hiki:99', 'conj:x:te', 'rp:nope:0', 'story:x', 'c:x']) expect(reviewQuestion(id)).toBeNull();
  });
});

describe('a review session', () => {
  it('takes only what is due, shakiest first, and leaves out whole passages', () => {
    const srs = { 'h:あ': rec(10, 3), 'h:い': rec(10, 0), 'h:う': rec(99), 'story:a': rec(1), 'c:a': rec(1), 'k:ア': { ...rec(1), seen: 0 } };
    expect(dueIds(srs, 50)).toEqual(['h:い', 'h:あ']);
    expect(nextDue(srs, 50)).toBe(99);
    expect(nextDue({}, 50)).toBeNull();
  });

  it('mixes kinds of practice instead of asking twelve kana in a row', () => {
    const srs: Record<string, SrsRecord> = Object.fromEntries(ALL_KANA.slice(0, 40).map((k) => [k.id, rec(1, 0)]));
    for (const id of ['particle:wa-cat', 'kj:人', 'time:4:30']) srs[id] = rec(1, 4);
    const ids = reviewSession(srs, new Set(), REVIEW_SIZE, Math.random, 50).map((q) => q.id);
    expect(ids).toHaveLength(REVIEW_SIZE);
    expect(new Set(ids).size).toBe(REVIEW_SIZE);
    for (const id of ['particle:wa-cat', 'kj:人', 'time:4:30']) expect(ids.slice(0, 4)).toContain(id);
  });

  it('says when the next review comes', () => {
    expect(whenDue(5 * 60_000, 0)).toBe('in a few minutes');
    expect(whenDue(HOUR, 0)).toBe('in 1 hour');
    expect(whenDue(24 * HOUR, 0)).toBe('tomorrow');
    expect(whenDue(72 * HOUR, 0)).toBe('in 3 days');
    const early = new Date(2026, 5, 10, 0, 5).getTime();
    expect(whenDue(new Date(2026, 5, 10, 20, 5).getTime(), early)).toBe('in 20 hours');
    expect(whenDue(new Date(2026, 5, 11, 0, 30).getTime(), early)).toBe('tomorrow');
  });
});

describe('the review screen', () => {
  const open = (srs: Record<string, SrsRecord>) => {
    const m = new Map<string, string>();
    const store = new Store({ getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) });
    store.update((d) => { d.srs = srs; });
    const { el } = reviewScreen({ store, go: vi.fn() } as unknown as App);
    document.body.replaceChildren(el);
    return { store, el };
  };
  const named = (el: HTMLElement, text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.includes(text));

  it('says so when nothing is due', () => {
    expect(open({}).el.textContent).toContain('Nothing to review');
  });

  it('records a miss against the same item, says why and waits for the player', () => {
    const { store, el } = open({ 'h:あ': rec(1, 3) });
    [...el.querySelectorAll<HTMLButtonElement>('.choice')].find((b) => b.textContent !== 'a')!.click();
    expect(store.data.srs['h:あ']).toMatchObject({ box: 1, wrong: 1 });
    expect(el.textContent).toContain('あ is “a”.');
    named(el, 'Got it')!.click();
    expect(el.textContent).toContain('Review done!');
    expect(store.data.stats.rounds).toBe(1);
  });
});
