import { ALL_KANA, toKatakana } from '../../src/data/kana';
import { ALL_WORDS, WORDS } from '../../src/data/vocab';
import { KANJI, primaryReading } from '../../src/data/kanji';
import { PHRASES } from '../../src/data/phrases';
import { CONVERSATIONS } from '../../src/data/conversations';
import { STORIES } from '../../src/data/stories';
import { SCENES } from '../../src/data/roleplay';
import { BLANK, PARTICLES } from '../../src/data/particles';
import { ONOMATOPOEIA, ONO_BLANK } from '../../src/data/onomatopoeia';
import { keigoRounds } from '../../src/data/keigo';
import { COUNTERS } from '../../src/data/counters';
import { DURATION_MAX, DURATION_UNITS, dayReadings, durationReadings, hourReadings, minuteReadings, monthReading } from '../../src/data/time';
import { CULTURE } from '../../src/data/culture';
import { DAY_TRIPS } from '../../src/data/daytrips';
import { SHOP } from '../../src/data/shop';
import { SEASONAL_TREATS } from '../../src/data/seasons';
import { STOPS, STOP_BY_ID, type StudyLevel } from '../../src/data/journey';
import { ADJECTIVES, ADJ_FORM_LABEL, conjugateAdj, type AdjForm } from '../../src/core/adjectives';
import { FORM_LABEL, conjugate, formMakesSense, isVerbEntry, type Form } from '../../src/core/conjugate';
import { grammarsAt, sentencesThrough } from '../../src/core/sentences';
import { readingOf } from '../../src/core/furigana';
import { isSpoken } from '../../src/games/roleplay';
import { clipKey, segments } from '../../src/core/voicepack';

/** One thing to record. */
export interface VoiceText {
  /** what the app looks it up by */
  key: string;
  /** what the synthesizer reads: with kanji where we have them, so the pitch accent comes out right */
  say: string;
  /** the kana it must come out as */
  kana: string;
  level: StudyLevel;
}

const written = (markup: string): string => markup.replace(/\{([^|}]+)\|([^}]+)\}/g, '$1');

/** Everything the games and lessons say aloud, once each, filed under the first level that needs it. */
export function voiceTexts(): VoiceText[] {
  const out = new Map<string, VoiceText>();
  const add = (level: StudyLevel, kana: string, say = kana): void => {
    const key = clipKey(kana);
    // the synthesizer skips the N of "N3"
    const letters = (t: string): string => t.replace(/N(?=[1-5])/g, 'エヌ');
    if (key && !out.has(key)) out.set(key, { key, say: letters(say), kana: letters(kana), level });
  };
  /** longer texts are said sentence by sentence, so repeated ones are stored once */
  const addText = (level: StudyLevel, kana: string, say = kana): void => {
    const k = segments(kana);
    const s = segments(say);
    k.forEach((x, i) => add(level, x, k.length === s.length ? s[i] : x));
  };
  const at = (stop: string): StudyLevel => STOP_BY_ID.get(stop)?.tier ?? 'N1';
  const from = (index: number): StudyLevel => STOPS[index]?.tier ?? 'N1';

  // alone, は and へ are the letters ha and he; katakana keeps the synthesizer from reading them as particles
  for (const k of ALL_KANA) add('Kana', k.char, toKatakana(k.char));
  const early = new Set(WORDS.map((w) => w.id));
  for (const w of ALL_WORDS) add(early.has(w.id) ? 'Kana' : w.tier, w.reading, w.kanji ?? w.reading);
  for (const p of PHRASES) addText(from(p.from), p.kana);
  for (const text of ['つぎは、', 'まもなく、', 'です。', 'こんにちは']) addText('Kana', text);
  for (const s of STOPS) {
    addText('Kana', s.reading, s.jp);
    addText('Kana', `${s.reading}です。`, `${s.jp}です。`);
  }
  for (const k of KANJI) add(at(k.stop), primaryReading(k), toKatakana(primaryReading(k)));
  for (const s of sentencesThrough(STOPS.length - 1)) addText(at(s.stop), s.chunks.join(' '));
  for (const s of STOPS) for (const g of grammarsAt(s.id)) for (const e of g.examples) addText(s.tier, readingOf(e.jp), written(e.jp));
  for (const p of PARTICLES) {
    const text = p.text.replace(BLANK, p.answer);
    addText(at(p.from), readingOf(text), written(text));
  }
  for (const o of ONOMATOPOEIA) {
    add(at(o.from), o.word);
    const text = o.ex.replace(ONO_BLANK, o.word);
    addText(at(o.from), readingOf(text), written(text));
  }
  for (const r of keigoRounds()) {
    const text = r.use.ex.replace('＿＿', r.use.form);
    addText(at(r.verb.from), readingOf(text), written(text));
  }
  for (const c of CONVERSATIONS) for (const l of c.lines) addText(from(c.from), l.jp);
  for (const s of STORIES) for (const p of s.text) addText(at(s.from), readingOf(p), written(p));
  for (const s of SCENES) for (const t of s.turns) for (const jp of [t.npc, ...t.replies.filter((r) => r.ok).map((r) => r.jp)]) if (isSpoken(jp)) addText(at(s.from), jp);
  for (const c of COUNTERS) for (const r of c.readings) add(at(c.from), r[0]!);
  // clock times and dates are said as two clips: よじ + じゅっぷん, しがつ + はつか
  for (let h = 1; h <= 12; h++) add('N5', hourReadings(h)[0]!, `${h}時`);
  for (let m = 1; m < 60; m++) add('N5', minuteReadings(m)[0]!);
  for (let m = 1; m <= 12; m++) add('N5', monthReading(m), `${m}月`);
  for (let d = 1; d <= 31; d++) add('N5', dayReadings(d)[0]!);
  for (const u of DURATION_UNITS) for (let n = 1; n <= DURATION_MAX[u]; n++) add('N4', durationReadings(u, n)[0]!);
  for (const w of ALL_WORDS.filter((x) => isVerbEntry(x.reading, x.en))) for (const f of Object.keys(FORM_LABEL) as Form[]) if (formMakesSense(w.reading, f)) add(early.has(w.id) ? 'N5' : w.tier, conjugate(w.reading, f));
  for (const a of ADJECTIVES) for (const f of Object.keys(ADJ_FORM_LABEL) as AdjForm[]) add('N5', conjugateAdj(a, f));
  // sights, day trips and the market
  for (const [stop, c] of Object.entries(CULTURE)) for (const s of c.spots) addText(at(stop), readingOf(s.jp), written(s.jp));
  for (const t of DAY_TRIPS) {
    addText(at(t.from), readingOf(t.jp), written(t.jp));
    addText(at(t.from), t.phrase[0]);
  }
  for (const it of [...SHOP, ...SEASONAL_TREATS]) addText(it.from ? at(it.from) : 'N5', readingOf(it.jp), written(it.jp));
  addText('N5', 'いただきます！ おいしい！');
  return [...out.values()];
}
