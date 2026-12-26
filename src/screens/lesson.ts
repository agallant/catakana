import type { App, Screen } from '../ui/app';
import { fill, h, raw } from '../ui/dom';
import { STOP_BY_ID, STOPS } from '../data/journey';
import { lessonBatch } from '../core/items';
import { sfx, speak } from '../core/audio';
import { MNEMONICS } from '../data/mnemonics';
import type { Item } from '../games/types';
import { WORDS } from '../data/vocab';
import { toHiragana } from '../data/kana';
import { romajiHints } from '../core/romaji';
import { grammarsAt } from '../core/sentences';
import type { GrammarPoint } from '../data/n5';
import { KANJI_BY_CHAR } from '../data/kanji';
import { ALL_WORDS } from '../data/vocab';
import { loadStrokes } from '../core/strokes';
import { strokeAnimation } from '../ui/writer';
import { track } from '../core/progress';

/** Stroke-order animation slot, filled once the stroke data has loaded. */
function strokesFor(text: string): HTMLElement {
  const slot = h('div', { class: 'writers' });
  void loadStrokes().then((data) => {
    const chars = [...text].filter((c) => data[c]);
    slot.replaceChildren(...chars.map((c) => strokeAnimation(data[c]!, chars.length > 1 ? 96 : 130)));
  });
  return slot;
}

function kanjiCard(item: Item): (HTMLElement | null)[] {
  const k = KANJI_BY_CHAR.get(item.text);
  const examples = ALL_WORDS.filter((w) => w.kanji?.includes(item.text)).slice(0, 3);
  return [
    h('div', { class: 'small' }, '🈁 Kanji'),
    h('div', { class: 'kanji-row' }, h('div', { class: 'lesson-glyph jp' }, item.text), strokesFor(item.text)),
    h('div', { class: 'lesson-en' }, raw(`${item.emoji ?? ''} ${item.en ?? ''}`)),
    k ? h('div', { class: 'readings' }, k.kun.length ? h('div', null, h('strong', null, 'kun: '), h('span', { class: 'jp' }, k.kun.join('、'))) : null, k.on.length ? h('div', null, h('strong', null, 'on: '), h('span', { class: 'jp' }, k.on.join('、'))) : null) : null,
    examples.length
      ? h('div', { class: 'example' }, examples.map((w) => h('div', null, h('ruby', { class: 'jp' }, w.kanji ?? w.jp, h('rt', null, w.reading)), raw(` ${w.emoji} ${w.en}`))))
      : null,
    h('p', { class: 'small' }, 'kun = native Japanese reading (used alone) · on = Chinese-derived reading (used in compounds)'),
  ];
}

type Card = { kind: 'item'; item: Item } | { kind: 'grammar'; g: GrammarPoint };

export const grammarId = (g: GrammarPoint): string => `g:${g.id}`;

/** Romaji hidden behind a tap once the training wheels come off. */
function revealRomaji(romaji: string): HTMLElement {
  const b = h('button', { class: 'chip reveal' }, 'Show romaji');
  b.addEventListener('click', () => {
    b.textContent = romaji;
    b.disabled = true;
  });
  return h('div', { class: 'lesson-romaji' }, b);
}

function exampleFor(item: Item): { jp: string; romaji: string; en: string; emoji: string } | null {
  if (item.kind !== 'kana') return null;
  const w = WORDS.find((x) => x.jp.startsWith(item.text) || x.jp.includes(item.text));
  return w ? { jp: w.jp, romaji: w.romaji, en: w.en, emoji: w.emoji } : null;
}

/** Flash-card style intro lesson: grammar first (N5 stops), then new kana / words. */
export function lessonScreen(app: App, params: string[]): Screen {
  // params[0] is the lesson (the stop whose lesson it is); you do it at the place you are visiting
  const stop = STOP_BY_ID.get(params[0] ?? '') ?? STOPS[0]!;
  const home = `stop/${STOP_BY_ID.get(app.place)?.id ?? stop.id}/${stop.id}`;
  const idx = STOPS.indexOf(stop);
  const introduced = new Set(app.store.data.introduced);
  const { items } = lessonBatch(idx, introduced);
  // grammar cards: the stop's points not yet learned, or all of them when reviewing
  const review = items.length === 0 || params[1] === 'grammar';
  const grammars = grammarsAt(stop.id).filter((gp) => review || !introduced.has(grammarId(gp)));
  const cards: Card[] = [
    ...grammars.map((g) => ({ kind: 'grammar' as const, g })),
    ...items.map((item) => ({ kind: 'item' as const, item })),
  ];
  const hints = romajiHints(app.store.data, idx);
  let i = 0;
  const card = h('div', { class: 'lesson-card' });
  const dots = h('div', { class: 'dots' });

  const idOf = (c: Card): string => (c.kind === 'grammar' ? grammarId(c.g) : c.item.id);

  const showGrammar = (gp: GrammarPoint): void => {
    fill(
      card,
      h('div', { class: 'small' }, '📐 Grammar'),
      h('h2', null, raw(gp.title)),
      h('div', { class: 'grammar-pattern jp' }, gp.pattern),
      h('p', null, raw(gp.explain)),
      gp.examples.map((ex) =>
        h('div', { class: 'grammar-ex' }, h('div', { class: 'jp' }, ex.jp, ' ', h('button', { class: 'btn small ghost', onClick: () => void speak(ex.jp), 'aria-label': 'Hear example' }, '🔊')), h('small', null, raw(ex.en))),
      ),
    );
  };
  const showItem = (item: Item): void => {
    if (item.kind === 'kanji') {
      fill(card, ...kanjiCard(item), h('button', { class: 'btn primary', onClick: () => void speak(item.reading) }, '🔊 Hear it'));
      void speak(item.reading);
      return;
    }
    const ex = exampleFor(item);
    const mn = MNEMONICS[item.text];
    fill(
      card,
      item.kind === 'kana' ? h('div', { class: 'kanji-row' }, h('div', { class: 'lesson-glyph jp' }, item.text), strokesFor(item.text)) : h('div', { class: `lesson-glyph jp ${[...item.text].length > 2 ? 'long' : ''}` }, item.text),
      item.kanji ? h('div', { class: 'kanji-peek jp' }, `written: ${item.kanji}`) : null,
      item.kind === 'kana'
        ? h('div', { class: 'lesson-romaji' }, item.romaji, item.script === 'katakana' ? h('span', { class: 'twin jp' }, ` = ${toHiragana(item.text)}`) : null)
        : hints
          ? h('div', { class: 'lesson-romaji small-romaji' }, item.romaji)
          : revealRomaji(item.romaji),
      item.en ? h('div', { class: 'lesson-en' }, raw(`${item.emoji ?? ''} ${item.en}`)) : null,
      mn ? h('div', { class: 'mnemonic' }, `🐾 ${mn}`) : null,
      ex ? h('div', { class: 'example' }, 'e.g. ', h('span', { class: 'jp' }, ex.jp), hints ? ` (${ex.romaji})` : '', raw(` ${ex.emoji} ${ex.en}`)) : null,
      h('button', { class: 'btn primary', onClick: () => void speak(item.reading) }, '🔊 Hear it'),
    );
    void speak(item.reading);
  };
  const show = (): void => {
    const c = cards[i]!;
    if (c.kind === 'grammar') showGrammar(c.g);
    else showItem(c.item);
    dots.replaceChildren(...cards.map((_, k) => h('span', { class: `dot ${k === i ? 'on' : k < i ? 'seen' : ''}` })));
  };
  const next = (): void => {
    sfx.tap();
    app.store.introduce([idOf(cards[i]!)]);
    if (i < cards.length - 1) {
      i++;
      show();
    } else {
      app.store.introduce(cards.map(idOf));
      track(app.store, { type: 'lesson' });
      app.go(home);
    }
  };
  const el = h(
    'div',
    { class: 'screen lesson' },
    h('div', { class: 'row' }, h('button', { class: 'btn ghost small', onClick: () => app.go(home) }, '← Back'), h('strong', null, `${stop.emoji} ${stop.name} lesson`)),
    dots,
    card,
    h(
      'div',
      { class: 'row' },
      h('button', { class: 'btn ghost', onClick: () => { if (i > 0) { i--; show(); } } }, '◀'),
      h('button', { class: 'btn primary big', onClick: next }, 'Next ▶'),
    ),
  );
  if (cards.length) show();
  else queueMicrotask(() => app.go(home));
  return { el };
}
