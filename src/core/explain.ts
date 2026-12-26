import type { Item } from '../games/types';
import { BASE, GEM, NUMS, written, type Counter } from '../data/counters';
import { DURATION_KANJI, dayReadings, durationReadings, hourReadings, minuteReadings, monthReading, number, type DurationUnit } from '../data/time';
import type { KeigoRound } from '../data/keigo';
import { conjugateAdj, type AdjForm, type Adjective } from './adjectives';
import { classify, conjugate, type Form } from './conjugate';
import { explain } from '../i18n';
import { readingOf } from './furigana';
import { PARTICLES } from './sentences';

/**
 * One line on why an answer was wrong. The rules are worked out from the same functions that decide the
 * right answer, so an explanation can't disagree with the game.
 */

const inKana = (it: Item): string => (it.reading && it.reading !== it.text ? `${it.text} (${it.reading})` : it.text);

const meaningOf = (it: Item): string => (it.kind === 'kana' ? it.romaji : it.en ?? '');

/** "さ is “sa”. You picked ち, “chi”." */
export function itemWhy(right: Item, picked?: Item): string {
  const verb = right.kind === 'kana' ? 'is' : 'means';
  const other = picked && picked.id !== right.id ? ` You picked ${inKana(picked)}, “${meaningOf(picked)}”.` : '';
  return explain(`${inKana(right)} ${verb} “${meaningOf(right)}”.${other}`);
}

/** For answers you spell or type yourself. */
export function spellingWhy(right: Item, wrote: string): string {
  const what = right.en ? ` (“${right.en}”)` : '';
  const how = right.reading !== right.text ? `${right.text} is read ${right.reading}` : `It is ${right.reading}`;
  const sound = right.romaji ? `, ${right.romaji}` : '';
  return explain(`${how}${sound}${what}.${wrote ? ` You wrote ${wrote}.` : ''}`);
}

export function verbWhy(verb: string, form: Form): string {
  const right = conjugate(verb, form);
  const cls = classify(verb);
  if (cls === 'suru' || cls === 'kuru') return explain(`する and くる are irregular: ${verb} → ${right}.`);
  const stem = verb.slice(0, -1);
  const last = verb.slice(-1);
  // ある → ない drops the stem altogether, and いく breaks the く → いて rule
  if (!right.startsWith(stem) || (verb === 'いく' && (form === 'te' || form === 'ta'))) return explain(`${verb} is an exception: ${verb} → ${right}.`);
  const ending = right.slice(stem.length);
  if (cls === 'ichidan') return explain(`${verb} is a る-verb: drop る and add ${ending}. ${right}.`);
  return explain(`${verb} is an う-verb ending in ${last}: ${last} → ${ending}. ${right}.`);
}

export function adjectiveWhy(adj: Adjective, form: AdjForm): string {
  const right = conjugateAdj(adj, form);
  if (adj.reading === 'いい') return explain(`いい is an exception: it changes from よい. いい → ${right}.`);
  if (adj.kind === 'na') return explain(`${adj.reading} is a な-adjective: add ${right.slice(adj.reading.length)}. ${right}.`);
  return explain(`${adj.reading} is an い-adjective: swap the last い for ${right.slice(adj.reading.length - 1)}. ${right}.`);
}

export function counterWhy(c: Counter, n: number): string {
  const right = c.readings[n - 1]![0]!;
  const what = `${c.kanji} counts ${c.what}.`;
  if (c.id === 'tsu') return explain(n === 10 ? `${what} Ten is just とお, with no つ.` : `${what} It uses the old Japanese numbers: ${right}.`);
  if (c.id === 'nin' && n <= 2) return explain(`${what} One and two are special: ひとり, ふたり.`);
  const base = BASE[c.id]!;
  const num = NUMS[n - 1]!;
  const gem = GEM[n];
  if (right === num + base) return explain(`${what} ${written(c, n)} has no sound change: ${num} + ${base} = ${right}.`);
  if (gem && right.startsWith(gem)) return explain(`${what} ${num} shortens to ${gem} here: ${right}.`);
  if (right.startsWith(num)) return explain(`${what} After ${num}, ${base} becomes ${right.slice(num.length)}: ${right}.`);
  return explain(`${what} ${written(c, n)} is ${right}, not ${num + base}.`);
}

/** ", not よんじ" when the plain number would be a natural slip and isn't accepted. */
const notNaive = (accepted: string[], naive: string): string => (accepted.includes(naive) ? '' : `, not ${naive}`);

export function timeWhy(hour: number, minute: number): string {
  const hours = hourReadings(hour);
  const h = explain(`${hour} o’clock is ${hours[0]}${notNaive(hours, `${number(hour)}じ`)}.`);
  if (minute === 0) return h;
  const mins = minuteReadings(minute);
  if (minute === 30) return explain(`${h} Half past is はん or ${mins[0]}.`);
  return explain(`${h} ${minute} minute${minute === 1 ? '' : 's'} is ${mins[0]}${notNaive(mins, `${number(minute)}ふん`)}.`);
}

export function dateWhy(month: number, day: number): string {
  const m = monthReading(month);
  const days = dayReadings(day);
  return explain(`Month ${month} is ${m}${notNaive([m], `${number(month)}がつ`)}. Day ${day} is ${days[0]}${notNaive(days, `${number(day)}にち`)}.`);
}

const DURATION_SUFFIX: Record<DurationUnit, string> = { hour: 'じかん', week: 'しゅうかん', month: 'かげつ', year: 'ねん' };

export function durationWhy(unit: DurationUnit, n: number): string {
  const right = durationReadings(unit, n);
  return explain(`${n}${DURATION_KANJI[unit]} is ${right[0]}${notNaive(right, number(n) + DURATION_SUFFIX[unit])}.`);
}

export function keigoWhy(r: KeigoRound): string {
  const form = readingOf(r.use.form);
  return explain(r.dir === 'sonkei' ? `The guest is acting, so use the respectful form: ${form}.` : `You are acting, so use the humble form: ${form}.`);
}

/** Where a sentence built from word-cars went wrong: the first car out of place. */
export function orderWhy(right: string[], placed: string[]): string {
  const i = right.findIndex((c, k) => c !== placed[k]);
  const want = right[i];
  if (want === undefined) return '';
  const got = placed[i];
  const particle = (c: string): boolean => c.length > 1 && PARTICLES.includes(c.slice(-1));
  if (got && particle(got) && particle(want) && got.slice(0, -1) === want.slice(0, -1)) return explain(`Here it is ${want}, not ${got}: look at the particle.`);
  return explain(i === 0 ? `The sentence starts with ${want}.` : `After ${right[i - 1]} comes ${want}.`);
}
