import { ALL_KANA, KANA_BY_ID, toHiragana } from '../data/kana';
import { ALL_WORDS, WORD_BY_ID, type Word } from '../data/vocab';
import { KANJI, KANJI_BY_CHAR, primaryReading, type Kanji } from '../data/kanji';
import { STOP_BY_ID, STOPS } from '../data/journey';
import { BLANK, PARTICLES, particleDistractors } from '../data/particles';
import { keigoDistractors, keigoRounds } from '../data/keigo';
import { ONOMATOPOEIA, ONO_BLANK } from '../data/onomatopoeia';
import { COUNTERS, counterDistractors, written } from '../data/counters';
import { DURATION_KANJI, dayDistractors, dayReadings, durationDistractors, durationReadings, monthReading, timeDistractors, timeReadings, type DurationUnit } from '../data/time';
import { SCENES } from '../data/roleplay';
import { PHRASES } from '../data/phrases';
import { ADJECTIVES, ADJ_FORM_LABEL, conjugateAdj, wrongAdjForms, type AdjForm } from './adjectives';
import { conjugate, FORM_LABEL, wrongForms, type Form } from './conjugate';
import { readingOf } from './furigana';
import { wordItem, withKnownKanji } from './items';
import { sentencesThrough } from './sentences';
import { isDue, shuffle, type SrsRecord } from './srs';

/**
 * Today's review: anything you have met in any game comes back when spaced repetition says it is due,
 * as one tap-to-answer question. The answer updates the same record the game itself uses.
 */

export interface ReviewQuestion {
  /** the practice record this question answers for */
  id: string;
  /** what to do, e.g. "What does this mean?" */
  ask: string;
  /** shown large; `{漢字|かな}` furigana markup is allowed */
  prompt: string;
  /** a clue shown under the prompt */
  clue?: string;
  /** is the prompt a whole sentence (shown smaller)? */
  sentence?: boolean;
  choices: string[];
  /** index of the correct choice */
  answer: number;
  /** are the choices Japanese? */
  jp: boolean;
  /** one line on why, shown after a wrong answer */
  why: string;
  /** said aloud after answering */
  say: string;
}

type Rng = () => number;
type Draft = Omit<ReviewQuestion, 'id' | 'choices' | 'answer'> & { right: string; wrong: string[] };

const plainMeaning = (en: string): string => en.replace(/\(.*?\)/g, '').trim().toLowerCase();

const glosses = (en: string): string[] => plainMeaning(en).split(/\s*[/,;]\s*/).filter(Boolean);

/** Do two meanings share one of their translations ("history" and "history / career")? */
export function sameGloss(a: string, b: string): boolean {
  const other = glosses(b);
  return glosses(a).some((g) => other.includes(g));
}

/** The first `n` different strings that aren't `right`. */
function others(right: string, cands: Iterable<string>, n = 3): string[] {
  const out: string[] = [];
  for (const c of cands) {
    if (c && c !== right && !out.includes(c)) out.push(c);
    if (out.length === n) break;
  }
  return out;
}

function kana(id: string, rng: Rng): Draft | null {
  const k = KANA_BY_ID.get(id);
  if (!k) return null;
  const pool = shuffle(ALL_KANA.filter((o) => o.script === k.script), rng);
  return { ask: 'How is this read?', prompt: k.char, right: k.romaji, wrong: others(k.romaji, pool.map((o) => o.romaji)), jp: false, why: `${k.char} is “${k.romaji}”.`, say: k.char };
}

/** Do two words overlap in meaning, or look the same (はな: flower, nose)? Then one can't be a wrong answer for the other. */
function clash(a: Word, b: Word): boolean {
  const x = plainMeaning(a.en);
  const y = plainMeaning(b.en);
  return a.reading === b.reading || x.includes(y) || y.includes(x) || sameGloss(a.en, b.en);
}

function word(id: string, rng: Rng, known: ReadonlySet<string>): Draft | null {
  const w = WORD_BY_ID.get(id);
  if (!w) return null;
  const pool = shuffle(ALL_WORDS.filter((o) => o.tier === w.tier && !clash(o, w)), rng);
  const { text } = withKnownKanji(wordItem(w), known);
  const prompt = text === w.reading ? text : `{${text}|${w.reading}}`;
  return { ask: 'What does this mean?', prompt, right: w.en, wrong: others(w.en, pool.map((o) => o.en)), jp: false, why: `${text}${text === w.reading ? '' : ` (${w.reading})`} means “${w.en}”.`, say: w.reading };
}

const kanjiReadings = (k: Kanji): string[] => [primaryReading(k), ...k.kun.map((r) => r.replace(/\(.*\)/, '')), ...k.on.map(toHiragana)].filter(Boolean);

function kanji(char: string, rng: Rng): Draft | null {
  const k = KANJI_BY_CHAR.get(char);
  if (!k) return null;
  const tier = STOP_BY_ID.get(k.stop)?.tier;
  const pool = shuffle(KANJI.filter((o) => o !== k && STOP_BY_ID.get(o.stop)?.tier === tier), rng);
  const reading = primaryReading(k);
  const why = `${k.char} is read ${reading} and means “${k.meaning}”.`;
  if (rng() < 0.5) return { ask: 'What does this kanji mean?', prompt: k.char, right: k.meaning, wrong: others(k.meaning, pool.map((o) => o.meaning).filter((m) => !sameGloss(m, k.meaning))), jp: false, why, say: reading };
  const own = kanjiReadings(k);
  return { ask: 'How is this kanji read?', prompt: k.char, clue: k.meaning, right: reading, wrong: others(reading, pool.map(primaryReading).filter((r) => !own.includes(r))), jp: true, why, say: reading };
}

/** A compound word from Kanji Bento, read in kana. */
function bento(id: string, rng: Rng): Draft | null {
  const w = WORD_BY_ID.get(id);
  if (!w?.kanji) return null;
  const near = shuffle(ALL_WORDS.filter((o) => o.kanji && o.kanji !== w.kanji && !o.katakana), rng).sort((a, b) => Math.abs(a.reading.length - w.reading.length) - Math.abs(b.reading.length - w.reading.length));
  return { ask: 'How is this word read?', prompt: w.kanji, clue: w.en, right: w.reading, wrong: others(w.reading, near.map((o) => o.reading)), jp: true, why: `${w.kanji} is read ${w.reading}: “${w.en}”.`, say: w.reading };
}

function particle(id: string, rng: Rng): Draft | null {
  const p = PARTICLES.find((o) => o.id === id);
  if (!p) return null;
  return { ask: `Which fits the ${BLANK}?`, prompt: p.text, clue: p.en, sentence: true, right: p.answer, wrong: particleDistractors(p, 3, rng), jp: true, why: p.why, say: readingOf(p.text.replace(BLANK, p.answer)) };
}

const KEIGO_ROUNDS = keigoRounds();

function keigo(id: string): Draft | null {
  const r = KEIGO_ROUNDS.find((o) => o.id === id);
  if (!r) return null;
  const guest = r.dir === 'sonkei';
  const why = `${readingOf(r.use.form)} is the ${guest ? 'respectful form, for what a guest does' : 'humble form, for what you do yourself'}.`;
  return { ask: guest ? 'The guest acts: which is respectful?' : 'You act: which is humble?', prompt: r.use.ex, clue: r.use.en, sentence: true, right: r.use.form, wrong: keigoDistractors(r, 3), jp: true, why, say: readingOf(r.use.ex.replace('＿＿', r.use.form)) };
}

function ono(id: string): Draft | null {
  const o = ONOMATOPOEIA.find((x) => x.id === id);
  if (!o) return null;
  return { ask: 'Which sound word fits?', prompt: o.ex, clue: o.exEn, sentence: true, right: o.word, wrong: others(o.word, o.wrong), jp: true, why: `${o.word} means “${o.en}”.`, say: readingOf(o.ex.replace(ONO_BLANK, o.word)) };
}

function count(id: string, n: number): Draft | null {
  const c = COUNTERS.find((o) => o.id === id);
  const right = c?.readings[n - 1]?.[0];
  if (!c || !right) return null;
  const [emoji, noun] = c.things[0]!;
  return { ask: 'How do you count these?', prompt: written(c, n), clue: `${emoji} × ${n} (${noun})`, right, wrong: others(right, counterDistractors(c, n)), jp: true, why: `${written(c, n)} is read ${right}. ${c.kanji} counts ${c.what}.`, say: right };
}

function verb(reading: string, form: Form): Draft | null {
  const w = ALL_WORDS.find((o) => o.reading === reading && o.en.startsWith('to '));
  if (!w || !(form in FORM_LABEL)) return null;
  const right = conjugate(reading, form);
  return { ask: `Change it to: ${FORM_LABEL[form]}`, prompt: reading, clue: w.en, right, wrong: others(right, wrongForms(reading, form)), jp: true, why: `${reading} → ${right}`, say: right };
}

function adjective(reading: string, form: AdjForm): Draft | null {
  const a = ADJECTIVES.find((o) => o.reading === reading);
  if (!a || !(form in ADJ_FORM_LABEL)) return null;
  const right = conjugateAdj(a, form);
  return { ask: `Change it to: ${ADJ_FORM_LABEL[form]}`, prompt: a.jp, clue: a.en, right, wrong: others(right, wrongAdjForms(a, form)), jp: true, why: `${a.reading} → ${right}`, say: right };
}

/** Every reading a clock time, date or duration accepts, and the usual slips. */
function clock(kind: string, a: string, b: string): Draft | null {
  const n = Number(b);
  if (kind === 'dur') {
    const unit = a as DurationUnit;
    if (!DURATION_KANJI[unit]) return null;
    const right = durationReadings(unit, n)[0]!;
    return { ask: 'How do you say this length of time?', prompt: `${n}${DURATION_KANJI[unit]}`, right, wrong: others(right, durationDistractors(unit, n)), jp: true, why: `${n}${DURATION_KANJI[unit]} is ${right}.`, say: right };
  }
  const m = Number(a);
  if (kind === 'time') {
    const shown = `${m}:${b.padStart(2, '0')}`;
    const right = timeReadings(m, n)[0]!;
    return { ask: 'How do you say this time?', prompt: shown, right, wrong: others(right, timeDistractors(m, n)), jp: true, why: `${shown} is ${right}.`, say: right };
  }
  const month = monthReading(m);
  const right = month + dayReadings(n)[0]!;
  return { ask: 'How do you say this date?', prompt: `${m}月${n}日`, right, wrong: others(right, dayDistractors(n).map((d) => month + d)), jp: true, why: `${m}月${n}日 is ${right}.`, say: right };
}

const SENTENCES = sentencesThrough(STOPS.length - 1);

function sentence(id: string, rng: Rng): Draft | null {
  const x = SENTENCES.find((o) => o.id === id);
  if (!x) return null;
  const tier = STOP_BY_ID.get(x.stop)?.tier;
  const pool = shuffle(SENTENCES.filter((o) => STOP_BY_ID.get(o.stop)?.tier === tier), rng);
  return { ask: 'What does this sentence mean?', prompt: x.chunks.join(''), sentence: true, right: x.en, wrong: others(x.en, pool.map((o) => o.en)), jp: false, why: `It means “${x.en}”`, say: x.chunks.join('') };
}

function phrase(id: string, rng: Rng): Draft | null {
  const p = PHRASES.find((o) => o.id === id);
  if (!p) return null;
  return { ask: 'What does this phrase mean?', prompt: p.jp, sentence: true, right: p.en, wrong: others(p.en, shuffle(PHRASES, rng).map((o) => o.en)), jp: false, why: `${p.jp} means “${p.en}”.`, say: p.kana };
}

function station(id: string, rng: Rng): Draft | null {
  const st = STOP_BY_ID.get(id);
  if (!st) return null;
  return { ask: 'Which station is this?', prompt: st.reading, right: st.name, wrong: others(st.name, shuffle(STOPS, rng).map((o) => o.name)), jp: false, why: `${st.reading} is ${st.name}.`, say: st.reading };
}

function reply(scene: string, turn: number): Draft | null {
  const sc = SCENES.find((o) => o.id === scene);
  const t = sc?.turns[turn];
  const right = t?.replies.find((r) => r.ok);
  if (!sc || !t || !right) return null;
  return { ask: `${sc.emoji} ${sc.title}: what do you say?`, prompt: t.npc, clue: t.en, sentence: true, right: right.jp, wrong: others(right.jp, t.replies.filter((r) => !r.ok).map((r) => r.jp)), jp: true, why: right.why, say: right.jp };
}

const PHRASE_IDS = new Set(PHRASES.map((p) => p.id));

/** The question for a practice record, or null when it can't be asked as one (stories and café chats are whole passages). */
export function reviewQuestion(id: string, known: ReadonlySet<string> = new Set(), rng: Rng = Math.random): ReviewQuestion | null {
  const [kind = '', a = '', b = ''] = id.split(':');
  const rest = id.slice(kind.length + 1);
  const draft = (): Draft | null => {
    if (KANA_BY_ID.has(id)) return kana(id, rng);
    if (WORD_BY_ID.has(id)) return word(id, rng, known);
    if (PHRASE_IDS.has(id)) return phrase(id, rng);
    switch (kind) {
      case 'kj': return kanji(rest, rng);
      case 'bento': return bento(rest, rng);
      case 'particle': return particle(rest, rng);
      case 'keigo': return keigo(id);
      case 'ono': return ono(rest);
      case 'count': return count(a, Number(b));
      case 'conj': return verb(a, b as Form);
      case 'adj': return adjective(a, b as AdjForm);
      case 'time':
      case 'date':
      case 'dur': return clock(kind, a, b);
      case 's': return sentence(id, rng);
      case 'st': return station(rest, rng);
      case 'rp': return reply(a, Number(b));
      default: return null;
    }
  };
  const d = draft();
  if (!d || d.wrong.length === 0) return null;
  const { right, wrong, ...q } = d;
  const choices = shuffle([right, ...wrong], rng);
  return { ...q, id, choices, answer: choices.indexOf(right) };
}

/** Which kind of practice a record belongs to, so one session mixes them. */
const kindOf = (id: string): string => (KANA_BY_ID.has(id) ? 'kana' : WORD_BY_ID.has(id) ? 'word' : PHRASE_IDS.has(id) ? 'phrase' : id.split(':')[0]!);

const PASSAGES = new Set(['story', 'c']);

/** Everything you have practised that is due again, the shakiest and longest overdue first. */
export function dueIds(srs: Record<string, SrsRecord>, now = Date.now()): string[] {
  return Object.entries(srs)
    .filter(([id, r]) => r.seen > 0 && isDue(r, now) && !PASSAGES.has(kindOf(id)))
    .sort(([, a], [, b]) => a.box - b.box || a.due - b.due)
    .map(([id]) => id);
}

export const REVIEW_SIZE = 12;
export const REVIEW_SIZE_KID = 6;

/** One session: takes turns between kinds of practice, so it isn't twelve kana in a row. */
export function reviewSession(srs: Record<string, SrsRecord>, known: ReadonlySet<string>, size = REVIEW_SIZE, rng: Rng = Math.random, now = Date.now()): ReviewQuestion[] {
  const byKind = new Map<string, string[]>();
  for (const id of dueIds(srs, now)) byKind.set(kindOf(id), [...(byKind.get(kindOf(id)) ?? []), id]);
  const out: ReviewQuestion[] = [];
  while (out.length < size && byKind.size > 0) {
    for (const [kind, ids] of byKind) {
      const q = reviewQuestion(ids.shift()!, known, rng);
      if (q && out.length < size) out.push(q);
      if (ids.length === 0) byKind.delete(kind);
    }
  }
  return out;
}

/** When the next thing comes due, or null when nothing is waiting. */
export function nextDue(srs: Record<string, SrsRecord>, now = Date.now()): number | null {
  const later = Object.entries(srs).filter(([id, r]) => r.seen > 0 && r.due > now && !PASSAGES.has(kindOf(id))).map(([, r]) => r.due);
  return later.length ? Math.min(...later) : null;
}
