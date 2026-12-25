import type { App, Screen } from '../ui/app';
import { fill, h } from '../ui/dom';
import { catSvg } from '../ui/cat';
import { gateForm } from '../ui/gate';
import { backupButton, backupCard } from '../ui/backup';
import { LIMITS, allowMore, backupDue, timeLeft, week, type DayTime } from '../core/playtime';
import type { SaveData } from '../core/store';

const minutes = (n: number): string => (n < 60 ? `${n} min` : `${Math.floor(n / 60)} h ${n % 60} min`);

/** Minutes per day as columns, with the number written on each. */
function weekChart(days: DayTime[]): HTMLElement {
  const top = Math.max(15, ...days.map((d) => d.minutes));
  return h(
    'ol',
    { class: 'week', 'aria-label': 'Minutes played on each of the last seven days' },
    days.map((d, i) =>
      h(
        'li',
        null,
        h('span', { class: 'week-num' }, String(d.minutes)),
        h('span', { class: 'week-track', 'aria-hidden': 'true' }, h('span', { class: 'week-bar', style: `height:${(d.minutes / top) * 100}%` })),
        h('span', { class: 'week-day' }, i === days.length - 1 ? 'Today' : d.label),
      ),
    ),
  );
}

function playerCard(app: App, id: string, d: SaveData, redraw: () => void): HTMLElement {
  const days = week(d);
  const total = days.reduce((n, x) => n + x.minutes, 0);
  const limit = d.settings.dailyLimit;
  const set = (fn: (s: SaveData) => void): void => {
    app.store.updatePlayer(id, fn);
    redraw();
  };
  return h(
    'section',
    { class: 'level-card' },
    h('h3', null, `🐱 ${d.name}`),
    h('p', { class: 'small' }, `${d.level} · ${d.stats.rounds} rounds and ${d.stats.correct} right answers so far`),
    h('p', null, h('strong', null, minutes(total)), ' in the last 7 days (minutes per day below)'),
    weekChart(days),
    d.settings.kid
      ? h(
          'div',
          null,
          h('div', { class: 'limit-label', id: `limit-${id}` }, 'Daily limit'),
          h('div', { class: 'chips', role: 'group', 'aria-labelledby': `limit-${id}` }, LIMITS.map((m) => h('button', { class: `chip ${m === limit ? 'on' : ''}`, 'aria-pressed': String(m === limit), onClick: () => set((s) => { s.settings.dailyLimit = m; }) }, m ? `${m} min` : 'None'))),
          timeLeft(d) === 0 ? h('button', { class: 'btn ghost small', onClick: () => set((s) => allowMore(s)) }, 'Allow 10 more minutes today') : null,
        )
      : h('p', { class: 'small' }, 'Daily limits are for players in Young learner mode.'),
  );
}

/** For parents and teachers: how much everyone plays, limits for young learners, and backups. */
export function grownupsScreen(app: App): Screen {
  const root = h('div', { class: 'screen grownups' });
  const title = h('h2', null, '👪 Grown-up corner');
  const back = h('button', { class: 'btn ghost', onClick: () => app.go('settings') }, 'Back to settings');
  const draw = (): void => {
    const everyone = app.store.everyone();
    fill(
      root,
      title,
      h('p', { class: 'hint' }, 'Only time spent actually playing is counted, and it never leaves this device.'),
      backupDue(app.store.data) ? backupCard(app) : null,
      everyone.map((p) => playerCard(app, p.id, p.data, draw)),
      h('p', { class: 'small' }, 'When the limit is reached, a round in progress can be finished, then the cat goes to sleep until tomorrow.'),
      h('div', { class: 'row' }, backupButton(app, { label: '💾 Save a backup', everyone: app.store.players().length > 1, onSaved: draw }), back),
    );
  };
  // anyone on a device with a young learner could be that young learner
  if (app.store.everyone().some((p) => p.data.settings.kid)) fill(root, title, gateForm(draw), back);
  else draw();
  return { el: root };
}

/** Shown instead of any other screen once a young learner's time for today is used up. */
export function restScreen(app: App): Screen {
  const store = app.store;
  const more = h('div', null);
  const others = store.players().length > 1;
  const el = h(
    'div',
    { class: 'screen results' },
    h('h2', null, `${store.data.name} is asleep`),
    h('div', { class: 'result-cat' }, catSvg(store.data.look, 'happy', 140)),
    h('p', null, 'That was a good day of Japanese! Come back tomorrow. おやすみ！'),
    others ? h('button', { class: 'btn ghost', onClick: () => app.go('who') }, 'Someone else is playing') : null,
    h('button', { class: 'btn ghost', onClick: () => fill(more, gateForm(() => { store.update((d) => allowMore(d)); app.render(); })) }, 'Grown-ups: 10 more minutes'),
    more,
    h('div', { class: 'row' }, h('button', { class: 'btn ghost', onClick: () => app.go('settings') }, '⚙️ Settings')),
  );
  return { el };
}
