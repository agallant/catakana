import { explain, tr } from '../i18n';
import { h, ruby, sleep, say } from '../ui/dom';
import type { FuriganaMode } from '../core/store';
import { sfx } from '../core/audio';
import type { GameContext, Item, ItemKind } from './types';
import { pickItems, sample, shuffle, type SrsRecord } from '../core/srs';
import { STOPS } from '../data/journey';
import { catSvg } from '../ui/cat';

export const ROUNDS = 10;

/** Pick the items for one session: new focus items first, then weakest of the pool. */
export function sessionItems(ctx: GameContext, n = ROUNDS, kinds?: ItemKind[]): Item[] {
  const ok = (i: Item) => !kinds || kinds.includes(i.kind);
  const pool = ctx.pool.filter(ok);
  const focus = ctx.focus.filter(ok);
  const records = ctx.store.data.srs;
  const half = Math.min(focus.length, Math.ceil(n / 2));
  const first = pickItems(focus, records, half);
  const rest = pickItems(
    pool.filter((p) => !first.includes(p)),
    records,
    n - first.length,
  );
  let out = [...first, ...rest];
  // cycle if the pool is tiny
  while (out.length < n && out.length > 0) out = out.concat(shuffle(out)).slice(0, n);
  return shuffle(out);
}

/** Distractors resembling the answer (same kind and script) from the pool. */
export function distractors(ctx: GameContext, answer: Item, n: number, keyOf: (i: Item) => string = (i) => i.text): Item[] {
  const same = ctx.pool.filter((p) => p.id !== answer.id && p.kind === answer.kind && p.script === answer.script);
  const unique = new Map<string, Item>();
  for (const p of same) {
    const key = keyOf(p);
    if (key !== keyOf(answer) && !unique.has(key)) unique.set(key, p);
  }
  const cands = [...unique.values()];
  if (cands.length < n) {
    // pad with look-alikes from any item of the same kind
    const seen = new Set([keyOf(answer), ...cands.map(keyOf)]);
    for (const p of [...ctx.pool, ...shuffle(ctx.wide)]) {
      if (cands.length >= n * 3) break;
      if (p.kind !== answer.kind || seen.has(keyOf(p))) continue;
      seen.add(keyOf(p));
      cands.push(p);
    }
  }
  // prefer similar length for words
  if (answer.kind === 'word') {
    cands.sort((a, b) => Math.abs(a.reading.length - answer.reading.length) - Math.abs(b.reading.length - answer.reading.length) + (Math.random() - 0.5));
    return cands.slice(0, n);
  }
  return shuffle(cands).slice(0, n);
}

/** Answer with the Enter key. The same key press must not also tap "Got it", which takes the focus after a miss. */
export function onEnter(input: HTMLElement, submit: () => void): void {
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    submit();
  });
}

export interface Shell {
  body: HTMLElement;
  setProgress(done: number, total: number): void;
  setLives(n: number): void;
  say(msg: string, mood?: 'happy' | 'sad' | 'think' | 'wow'): void;
  /** Tell screen-reader users what happened (visually hidden). */
  announce(msg: string): void;
  flash(ok: boolean): void;
  /**
   * Before the next question: a short beat after a right answer. After a miss the cat says why and the game
   * waits for a tap, so there is always time to read it.
   */
  settle(ok: boolean, ms: number, why?: string): Promise<void>;
  destroy(): void;
}

/** Correct answers in a row within the current game, so the chime climbs with a streak. */
let streak = 0;

/** Common chrome: back button, progress bar, a cat mascot who reacts. */
export { startingLives } from '../core/kid';

export function shell(ctx: Pick<GameContext, 'root' | 'store' | 'quit'>, title: string): Shell {
  streak = 0;
  const progress = h('div', { class: 'progress-fill' });
  // hearts are emoji, so screen readers get a plain count instead
  const lives = h('span', { class: 'lives', role: 'img' });
  const mascot = h('div', { class: 'mascot' }, catSvg(ctx.store.data.look, 'happy', 64));
  const bubble = h('div', { class: 'bubble', 'aria-live': 'polite' });
  const live = h('div', { class: 'sr-only', 'aria-live': 'polite' });
  const body = h('div', { class: 'game-body' });
  const top = h(
    'div',
    { class: 'game-top' },
    h('button', { class: 'btn ghost', onClick: () => ctx.quit(), 'aria-label': 'Quit' }, '✕'),
    h('div', { class: 'game-title' }, title),
    lives,
  );
  const bar = h('div', { class: 'progress', role: 'progressbar', 'aria-label': 'Progress', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0' }, progress);
  const chat = h('div', { class: 'chat' }, mascot, bubble);
  const el = h('div', { class: 'game' }, top, bar, body, chat, live);
  ctx.root.replaceChildren(el);

  let timer: number | undefined;
  return {
    body,
    setProgress(done, total) {
      const pct = total > 0 ? Math.round((done / total) * 100) : 0;
      progress.style.width = `${pct}%`;
      bar.setAttribute('aria-valuenow', String(pct));
      bar.setAttribute('aria-valuetext', tr(`${done} of ${total}`));
    },
    setLives(n) {
      lives.hidden = ctx.store.data.settings.kid;
      const left = Math.max(0, Math.min(3, n));
      lives.textContent = '❤️'.repeat(left) + '🤍'.repeat(3 - left);
      lives.setAttribute('aria-label', tr(`${left} of 3 lives left`));
    },
    say(msg, mood = 'happy') {
      say(bubble, msg);
      mascot.replaceChildren(catSvg(ctx.store.data.look, mood, 64));
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        mascot.replaceChildren(catSvg(ctx.store.data.look, 'happy', 64));
      }, 1600);
    },
    announce(msg) {
      say(live, msg);
    },
    flash(ok) {
      el.classList.remove('flash-ok', 'flash-bad');
      void el.offsetWidth;
      el.classList.add(ok ? 'flash-ok' : 'flash-bad');
    },
    settle(ok, ms, why) {
      if (ok) return sleep(ms);
      if (why) say(bubble, why);
      return new Promise((resolve) => {
        const go = h('button', { class: 'btn primary small', onClick: () => { go.remove(); resolve(); } }, 'Got it ▶');
        // holding down the Enter that sent the answer must not press this too
        go.addEventListener('keydown', (e) => { if (e.repeat && e.key === 'Enter') e.preventDefault(); });
        chat.appendChild(go);
        go.focus();
      });
    },
    destroy() {
      window.clearTimeout(timer);
    },
  };
}

export const PRAISE = ['Purrfect!', 'Nya-ice!', 'Pawsome!', 'Meow-velous!', 'Whisker-tastic!', 'Cat-tastic!', 'Great job!'];
export const OOPS = ['Oops, almost!', 'Nyot quite…', 'Try to remember this one!', 'Hiss-take! Next time!'];

export function praise(): string {
  return sample(PRAISE);
}
export function oops(): string {
  return sample(OOPS);
}

/** Right/wrong sound that tracks the streak, so the chime climbs with each answer in a row. */
export function chime(ok: boolean): void {
  streak = ok ? streak + 1 : 0;
  if (ok) sfx.correct(streak - 1);
  else sfx.wrong();
}

export function recordAnswer(ctx: GameContext, item: Item, ok: boolean, sh: Shell): void {
  ctx.store.recordAnswer(item.id, ok);
  chime(ok);
  sh.say(ok ? praise() : oops(), ok ? 'happy' : 'sad');
  sh.announce(answerAnnouncement(item, ok));
  sh.flash(ok);
}

/** What a screen reader hears after an answer: the right answer is otherwise only shown in colour. */
export function answerAnnouncement(item: Item, ok: boolean): string {
  if (ok) return 'Correct.';
  const reading = item.reading && item.reading !== item.text ? ` (${item.reading})` : '';
  const what = item.kind === 'kana' ? item.romaji : (item.en ?? '');
  return explain(`Not quite. ${item.text}${reading}${what && what !== item.text ? ` means ${what}` : ''}.`);
}

/** What an item means: emoji + English for words, the sound for kana. */
export function meaning(item: Item): string {
  return item.kind === 'kana' ? item.romaji : `${item.emoji ?? ''} ${item.en ?? ''}`.trim();
}

export function displayPrompt(item: Item, opts: { romaji?: boolean; furigana?: FuriganaMode } = {}): HTMLElement {
  const withRuby = item.kind === 'word' && item.text !== item.reading;
  return h(
    'div',
    { class: `prompt ${item.kind === 'word' ? 'prompt-word' : 'prompt-kana'}` },
    h('div', { class: 'prompt-jp jp' }, withRuby ? ruby(`{${item.text}|${item.reading}}`, opts.furigana ?? 'always') : item.text),
    opts.romaji ? h('div', { class: 'prompt-romaji' }, item.romaji) : null,
  );
}

/**
 * Pick up to `total` items, leading with this stop's JLPT level: up to `fresh` of the current
 * level, then spaced review of earlier levels, then more of the current level if review runs short.
 * `stopOf` gives the stop index from which an item is available.
 */
export function levelFirst<T extends { id: string }>(
  items: T[],
  stopOf: (item: T) => number,
  stopIndex: number,
  srs: Record<string, SrsRecord>,
  total: number,
  fresh: number,
  /** at most this many items from earlier levels (default: as many as fit) */
  reviewLimit = total,
): T[] {
  const tier = STOPS[stopIndex]?.tier;
  const current = items.filter((it) => STOPS[stopOf(it)]?.tier === tier);
  const review = items.filter((it) => !current.includes(it));
  const first = pickItems(current, srs, Math.min(fresh, current.length));
  const older = pickItems(review, srs, Math.min(reviewLimit, total - first.length, review.length));
  const rest = current.filter((it) => !first.includes(it));
  const extra = pickItems(rest, srs, Math.min(total - first.length - older.length, rest.length));
  return shuffle([...first, ...older, ...extra]);
}
