import { afterEach, describe, expect, it, vi } from 'vitest';
import { adjectiveWhy, counterWhy, dateWhy, durationWhy, itemWhy, orderWhy, spellingWhy, timeWhy, verbWhy } from '../src/core/explain';
import { sentencesThrough } from '../src/core/sentences';
import { STOPS } from '../src/data/journey';
import { COUNTERS } from '../src/data/counters';
import { ADJECTIVES, ADJ_FORM_LABEL, conjugateAdj, type AdjForm } from '../src/core/adjectives';
import { FORM_LABEL, conjugate, isVerbEntry, type Form } from '../src/core/conjugate';
import { ALL_WORDS } from '../src/data/vocab';
import { dayReadings, durationReadings, timeReadings, DURATION_MAX, DURATION_UNITS } from '../src/data/time';
import { shell } from '../src/games/common';
import { toWorkOn } from '../src/screens/placement';
import { defaultSave } from '../src/core/store';
import type { GameContext, Item } from '../src/games/types';
import type { Question } from '../src/core/placement';

const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

describe('verb and adjective rules', () => {
  it('names the kind of verb and the change', () => {
    expect(verbWhy('のむ', 'te')).toBe('のむ is an う-verb ending in む: む → んで. のんで.');
    expect(verbWhy('かう', 'nai')).toBe('かう is an う-verb ending in う: う → わない. かわない.');
    expect(verbWhy('たべる', 'masu')).toBe('たべる is a る-verb: drop る and add ます. たべます.');
    expect(verbWhy('かえる', 'masu')).toContain('う-verb ending in る: る → ります');
    for (const [v, f] of [['いく', 'te'], ['ある', 'nai']] as [string, Form][]) expect(verbWhy(v, f)).toContain('exception');
    expect(verbWhy('いく', 'masu')).toContain('く → きます');
    expect(verbWhy('べんきょうする', 'ta')).toContain('irregular');
  });
  it('always ends on the answer the game accepts', () => {
    for (const w of ALL_WORDS.filter((x) => isVerbEntry(x.reading, x.en))) for (const f of Object.keys(FORM_LABEL) as Form[]) expect(verbWhy(w.reading, f)).toMatch(new RegExp(`${conjugate(w.reading, f)}\\.$`));
    for (const a of ADJECTIVES) for (const f of Object.keys(ADJ_FORM_LABEL) as AdjForm[]) expect(adjectiveWhy(a, f)).toMatch(new RegExp(`${conjugateAdj(a, f)}\\.$`));
  });
  it('explains the い that is not an い-adjective, and the exception', () => {
    const adj = (r: string) => ADJECTIVES.find((a) => a.reading === r)!;
    expect(adjectiveWhy(adj('きれい'), 'neg')).toBe('きれい is a な-adjective: add じゃない. きれいじゃない.');
    expect(adjectiveWhy(adj('たかい'), 'past')).toBe('たかい is an い-adjective: swap the last い for かった. たかかった.');
    expect(adjectiveWhy(adj('いい'), 'neg')).toContain('よくない');
  });
});

describe('counting and time', () => {
  const c = (id: string) => COUNTERS.find((x) => x.id === id)!;
  it('explains the sound change, or that there is none', () => {
    expect(counterWhy(c('hiki'), 1)).toContain('いち shortens to いっ here: いっぴき.');
    expect(counterWhy(c('hiki'), 3)).toContain('After さん, ひき becomes びき: さんびき.');
    expect(counterWhy(c('mai'), 1)).toContain('no sound change: いち + まい = いちまい.');
    expect(counterWhy(c('nin'), 2)).toContain('ふたり');
    expect(counterWhy(c('nin'), 4)).toContain('is よにん, not よんにん');
    expect(counterWhy(c('tsu'), 10)).toContain('とお');
  });
  it('always contains the reading the game accepts', () => {
    for (const x of COUNTERS) for (const n of range(10)) expect(counterWhy(x, n)).toContain(x.readings[n - 1]![0]);
  });
  it('points out the irregular hours, minutes and days, and never rejects an accepted reading', () => {
    expect(timeWhy(4, 1)).toBe('4 o’clock is よじ, not よんじ. 1 minute is いっぷん, not いちふん.');
    expect(timeWhy(7, 30)).toBe('7 o’clock is しちじ. Half past is はん or さんじゅっぷん.');
    expect(dateWhy(4, 20)).toBe('Month 4 is しがつ, not よんがつ. Day 20 is はつか, not にじゅうにち.');
    expect(dateWhy(5, 15)).toBe('Month 5 is ごがつ. Day 15 is じゅうごにち.');
    expect(durationWhy('year', 4)).toBe('4年 is よねん, not よんねん.');
    const denied = (s: string) => [...s.matchAll(/not ([^\s.]+)/g)].map((m) => m[1]!);
    for (const h of range(12)) for (let m = 0; m < 60; m++) for (const d of denied(timeWhy(h, m))) expect(timeReadings(h, m).some((r) => r.startsWith(d) || r.endsWith(d)), `${h}:${m} ${d}`).toBe(false);
    for (const d of range(31)) for (const x of denied(dateWhy(5, d))) expect(dayReadings(d)).not.toContain(x);
    for (const u of DURATION_UNITS) for (const n of range(DURATION_MAX[u])) for (const x of denied(durationWhy(u, n))) expect(durationReadings(u, n)).not.toContain(x);
  });
});

describe('words and sentences', () => {
  const sa: Item = { id: 'h:さ', kind: 'kana', text: 'さ', reading: 'さ', romaji: 'sa' };
  const cat: Item = { id: 'w', kind: 'word', text: '猫', reading: 'ねこ', romaji: 'neko', en: 'cat' };
  it('compares with what was picked', () => {
    expect(itemWhy(sa, { ...sa, id: 'h:ち', text: 'ち', reading: 'ち', romaji: 'chi' })).toBe('さ is “sa”. You picked ち, “chi”.');
    expect(itemWhy(cat)).toBe('猫 (ねこ) means “cat”.');
    expect(spellingWhy(cat, 'ぬこ')).toBe('猫 is read ねこ, neko (“cat”). You wrote ぬこ.');
  });
  it('finds the first car out of place', () => {
    expect(orderWhy(['ねこが', 'さかなを', 'たべます'], ['ねこが', 'たべます', 'さかなを'])).toBe('After ねこが comes さかなを.');
    expect(orderWhy(['ねこが', 'ねます'], ['ねこを', 'ねます'])).toBe('Here it is ねこが, not ねこを: look at the particle.');
    expect(orderWhy(['ねこが', 'ねます'], ['ねます', 'ねこが'])).toBe('The sentence starts with ねこが.');
    // the same first letter is not a particle mix-up
    expect(orderWhy(['いま', 'ここに', 'いる'], ['いる', 'ここに', 'いま'])).toBe('The sentence starts with いま.');
  });
  it('only blames a particle when the two cars differ by one', () => {
    for (const s of sentencesThrough(STOPS.length - 1)) for (const want of s.chunks) for (const got of s.chunks) {
      const why = orderWhy([want], [got]);
      if (why.includes('particle')) expect([want, got].every((c) => /[はをにへでがの]$/.test(c)), `${s.id}: ${want} ${got}`).toBe(true);
    }
  });
});

describe('after a miss', () => {
  afterEach(() => vi.useRealTimers());
  it('waits for a tap, showing why; a right answer moves on by itself', async () => {
    const root = document.createElement('div');
    document.body.replaceChildren(root);
    const sh = shell({ root, store: { data: defaultSave() }, quit: () => undefined } as unknown as GameContext, 'Test');
    vi.useFakeTimers();
    let done = false;
    void sh.settle(false, 100, 'Because.').then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(done).toBe(false);
    expect(root.querySelector('.bubble')!.textContent).toBe('Because.');
    [...root.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Got it'))!.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(true);
    expect(root.textContent).not.toContain('Got it');
    let ok = false;
    void sh.settle(true, 100, 'x').then(() => { ok = true; });
    await vi.advanceTimersByTimeAsync(100);
    expect(ok).toBe(true);
  });
});

it('the placement result says what to work on, once per kind', () => {
  const q = (kind: Question['kind']) => ({ kind }) as Question;
  expect(toWorkOn([{ area: 'N5', question: q('vocab') }, { area: 'N4', question: q('particle') }, { area: 'N4', question: q('particle') }])).toEqual(['N4 particles: try Particle Pounce', 'N5 words: try Neko Pairs']);
  // a missed reading needs a game that asks for the reading
  expect(toWorkOn([{ area: 'N5', question: q('kanji') }])).toEqual(['N5 kanji readings: try Keyboard Cat']);
});
