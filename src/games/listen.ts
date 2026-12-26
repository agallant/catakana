import { fill, h, sleep } from '../ui/dom';
import type { GameDef, GameContext, Item } from './types';
import { distractors, recordAnswer, sessionItems, shell, startingLives } from './common';
import { itemWhy } from '../core/explain';
import { shuffle } from '../core/srs';

/** Listening: hear a sound (text-to-speech), pick what was said. */
export const listenGame: GameDef = {
  id: 'listen',
  name: 'Whisker Ears',
  jp: 'ききとり',
  emoji: '👂',
  blurb: 'Listen closely and pick what you heard.',
  kinds: ['kana', 'word'],
  skill: 'listening',
  available: () => true,
  start(ctx: GameContext) {
    const sh = shell(ctx, 'Whisker Ears 👂');
    // kanji are skipped: many share a sound (日/火 = ひ)
    const items = sessionItems(ctx, undefined, ['kana', 'word']);
    const options = ctx.level === 1 ? 3 : 4;
    let idx = 0;
    let correct = 0;
    let lives = startingLives(ctx.store.data.settings);
    sh.setLives(lives);

    const warn = h('p', { class: 'note', role: 'status', hidden: true }, '⚠️ That couldn’t be played. Tap Play to try again. If this device has no Japanese voice, go online once to download the built-in one.');

    let plays = 0;
    const next = async (): Promise<void> => {
      if (idx >= items.length || lives <= 0) {
        sh.destroy();
        return ctx.finish({ correct, total: items.length });
      }
      sh.setProgress(idx, items.length);
      const item = items[idx]!;
      const choices = shuffle([item, ...distractors(ctx, item, options - 1)]);
      let locked = false;
      const play = (slow = false): void => {
        const mine = ++plays;
        void ctx.speak(item.reading, { rate: slow ? 0.55 : 0.85, quiet: true }).then((spoke) => {
          // an earlier attempt says nothing about the one playing now
          if (mine === plays) warn.hidden = spoke || !ctx.store.data.settings.speech;
        });
      };
      const buttons = choices.map((c: Item) => {
        const b = h('button', { class: 'choice jp' }, c.text);
        b.addEventListener('click', () => {
          if (locked) return;
          locked = true;
          const ok = c.id === item.id;
          b.classList.add(ok ? 'right' : 'wrong');
          if (!ok) buttons.find((x) => x.textContent === item.text)?.classList.add('right');
          recordAnswer(ctx, item, ok, sh);
          if (ok) correct++;
          else {
            lives--;
            sh.setLives(lives);
          }
          void sh.settle(ok, 700, itemWhy(item, c)).then(() => {
            idx++;
            void next();
          });
        });
        return b;
      });
      fill(
        sh.body,
        warn,
        h(
          'div',
          { class: 'listen-row' },
          h('button', { class: 'btn big primary', onClick: () => play(), 'aria-label': 'Play sound' }, '🔊 Play'),
          h('button', { class: 'btn ghost', onClick: () => play(true), 'aria-label': 'Play slowly' }, '🐢 Slow'),
        ),
        h('div', { class: 'choices' }, ...buttons),
      );
      await sleep(250);
      play();
    };
    sh.say('What did you hear?', 'think');
    void next();
  },
};
