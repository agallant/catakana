import type { App, Screen } from '../ui/app';
import { fill, h, raw, ruby, sleep } from '../ui/dom';
import { sfx, speak } from '../core/audio';
import { chime, oops, praise, shell } from '../games/common';
import { REVIEW_SIZE, REVIEW_SIZE_KID, dueIds, nextDue, reviewSession } from '../core/review';
import { track } from '../core/progress';
import { catSvg } from '../ui/cat';
import { rewards } from './play';

/** Midnight-to-midnight days between two moments on the local calendar (a day can last 23 or 25 hours). */
function calendarDays(from: number, to: number): number {
  const day = (t: number): number => {
    const d = new Date(t);
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  };
  return Math.round((day(to) - day(from)) / 86_400_000);
}

/** "in 2 hours", "tomorrow", "in 5 days" */
export function whenDue(due: number, now = Date.now()): string {
  const hours = Math.round((due - now) / 3_600_000);
  if (hours < 1) return 'in a few minutes';
  const days = calendarDays(now, due);
  if (hours < 20 || days === 0) return `in ${hours} hour${hours === 1 ? '' : 's'}`;
  return days === 1 ? 'tomorrow' : `in ${days} days`;
}

/** Today's review: one short mixed session of whatever is due, from any game. */
export function reviewScreen(app: App): Screen {
  const store = app.store;
  const root = h('div', { class: 'screen play' });
  const { kid, furigana } = store.data.settings;
  const questions = reviewSession(store.data.srs, new Set(store.data.introduced), kid ? REVIEW_SIZE_KID : REVIEW_SIZE);
  const started = Date.now();
  let correct = 0;

  const caughtUp = (): HTMLElement => {
    const next = nextDue(store.data.srs);
    return h('p', null, next === null ? 'Play a lesson or a game first. What you practise comes back here when it is time to see it again.' : `You are all caught up. The next review is ${whenDue(next)}.`);
  };
  const back = h('button', { class: 'btn ghost', onClick: () => app.go('map') }, 'Back to the map');

  if (questions.length === 0) {
    root.append(h('div', { class: 'results' }, h('h2', null, 'Nothing to review'), h('div', { class: 'result-cat' }, catSvg(store.data.look, 'happy', 120)), caughtUp(), back));
    return { el: root };
  }

  const sh = shell({ root, store, quit: () => app.go('map') }, 'Today’s review 🔁');

  const finish = (): void => {
    sh.destroy();
    const total = questions.length;
    const r = rewards({ correct, total }, 1);
    store.markPlayed();
    store.update((d, now) => {
      d.stats.rounds++;
      d.stats.playMs += now - started;
    });
    store.addRewards(r.fish, r.xp);
    track(store, { type: 'answers', correct });
    track(store, { type: 'game', game: 'review', skill: 'review', correct, total, stars: r.stars });
    sfx.win();
    const left = dueIds(store.data.srs).length;
    root.replaceChildren(
      h(
        'div',
        { class: 'results' },
        h('h2', null, 'Review done!'),
        h('div', { class: 'result-cat' }, catSvg(store.data.look, 'wow', 130)),
        h('p', null, `${correct} / ${total} correct`),
        h('div', { class: 'reward-row' }, h('span', null, `🐟 +${r.fish}`), h('span', null, `⭐ +${r.xp} XP`)),
        left ? h('p', null, `${left} more ${left === 1 ? 'is' : 'are'} ready when you are.`) : caughtUp(),
        h('div', { class: 'row' }, left ? h('button', { class: 'btn primary', onClick: () => app.go('review') }, 'Review more') : null, back),
      ),
    );
  };

  const ask = (i: number): void => {
    const q = questions[i];
    if (!q) return finish();
    sh.setProgress(i, questions.length);
    let locked = false;
    const reveal = h('div', { class: 'review-why', 'aria-live': 'polite' });
    const next = (): void => {
      // the delay after a right answer can end once the player has left
      if (root.isConnected) ask(i + 1);
    };
    const buttons = q.choices.map((c, n) => {
      const b = h('button', { class: `choice text ${q.jp ? 'jp' : ''}` }, q.jp ? ruby(c, furigana) : raw(c));
      b.addEventListener('click', () => {
        if (locked) return;
        locked = true;
        const ok = n === q.answer;
        if (ok) correct++;
        store.recordAnswer(q.id, ok);
        b.classList.add(ok ? 'right' : 'wrong');
        buttons[q.answer]!.classList.add('right');
        chime(ok);
        sh.flash(ok);
        sh.say(ok ? praise() : oops(), ok ? 'happy' : 'sad');
        void speak(q.say);
        if (ok) return void sleep(900).then(next);
        // a miss waits for you: read why, then go on
        const go = h('button', { class: 'btn primary', onClick: next }, 'Got it ▶');
        fill(reveal, h('p', null, q.why), go);
        go.focus();
      });
      return b;
    });
    sh.body.replaceChildren(
      h('p', { class: 'hint' }, q.ask),
      h('div', { class: 'prompt' }, h('div', { class: `prompt-jp jp ${q.sentence ? 'keigo-ex' : ''}` }, ruby(q.prompt, furigana)), q.clue ? h('div', { class: 'prompt-romaji' }, raw(q.clue)) : null),
      h('div', { class: `choices ${q.choices.some((c) => c.length > 6) ? 'one-col' : ''}` }, buttons),
      reveal,
    );
  };
  sh.say('A little of everything you know!', 'think');
  ask(0);
  return { el: root };
}
