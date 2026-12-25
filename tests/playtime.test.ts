import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDLE_MS, addPlayTime, allowMore, backedUp, backupDue, remindLater, timeLeft, week } from '../src/core/playtime';
import { Store, dayKey, defaultSave } from '../src/core/store';
import { App } from '../src/ui/app';
import { grownupsScreen, restScreen } from '../src/screens/grownups';
import { h } from '../src/ui/dom';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;

describe('play time', () => {
  it('adds up per day and forgets old days', () => {
    const d = defaultSave();
    for (let i = 1; i <= 60; i++) addPlayTime(d, MIN, `2026-0${1 + Math.floor((i - 1) / 28)}-${String(((i - 1) % 28) + 1).padStart(2, '0')}`);
    expect(Object.keys(d.days)).toHaveLength(35);
    addPlayTime(d, 2 * MIN, '2026-03-04');
    expect(d.days['2026-03-04']).toBe(3 * MIN);
    expect(d.days['2026-01-01']).toBeUndefined();
  });
  it('shows a week ending today, across a month end', () => {
    const d = { days: { '2026-02-27': 10 * MIN, '2026-03-02': 25 * MIN, '2026-02-20': 99 * MIN } };
    const w = week(d, new Date(2026, 2, 2, 12));
    expect(w.map((x) => x.day)).toEqual(['2026-02-24', '2026-02-25', '2026-02-26', '2026-02-27', '2026-02-28', '2026-03-01', '2026-03-02']);
    expect(w.map((x) => x.minutes)).toEqual([0, 0, 0, 10, 0, 0, 25]);
  });
});

it('drops play time that cannot be right from a damaged save', () => {
  const d = { ...defaultSave(), days: { a: MIN, b: -99 * MIN, c: 'x' } };
  const store = new Store({ getItem: (k) => (k === 'catakana.save.v1' ? JSON.stringify(d) : null), setItem: () => undefined });
  expect(store.data.days).toEqual({ a: MIN });
});

describe('the daily limit', () => {
  const save = (played: number, limit = 30, kid = true) => {
    const d = defaultSave();
    Object.assign(d.settings, { kid, dailyLimit: limit });
    d.days.today = played * MIN;
    return d;
  };
  it('applies only to young learners with a limit', () => {
    expect(timeLeft(save(99, 0), 'today')).toBeNull();
    expect(timeLeft(save(99, 30, false), 'today')).toBeNull();
    expect(timeLeft(save(10), 'today')).toBe(20 * MIN);
    expect(timeLeft(save(31), 'today')).toBe(0);
  });
  it('can be stretched by ten minutes, for that day only', () => {
    const d = save(37);
    allowMore(d, 'today');
    expect(timeLeft(d, 'today')).toBe(10 * MIN);
    d.days.tomorrow = 30 * MIN;
    expect(timeLeft(d, 'tomorrow')).toBe(0);
  });
});

describe('backup reminder', () => {
  it('comes monthly once there is something to lose, and can wait a week', () => {
    const d = defaultSave();
    const now = 1_800_000_000_000;
    expect(backupDue(d, now)).toBe(false);
    d.stats.rounds = 20;
    expect(backupDue(d, now)).toBe(true);
    remindLater(d, now);
    expect(backupDue(d, now + 6 * DAY)).toBe(false);
    expect(backupDue(d, now + 8 * DAY)).toBe(true);
    backedUp(d, now + 8 * DAY);
    expect(backupDue(d, now + 37 * DAY)).toBe(false);
    expect(backupDue(d, now + 39 * DAY)).toBe(true);
  });
});

describe('in the app', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    location.hash = '';
  });
  afterEach(() => vi.useRealTimers());

  const start = (fn: (d: ReturnType<typeof defaultSave>) => void) => {
    const d = defaultSave();
    d.started = true;
    fn(d);
    localStorage.setItem('catakana.save.v1', JSON.stringify(d));
    const app = new App(document.body.appendChild(document.createElement('div')));
    app.register('map', () => ({ el: h('p', null, 'the map') }));
    app.register('rest', restScreen);
    app.register('settings', () => ({ el: h('p', null, 'the settings') }));
    return app;
  };

  it('counts time while somebody plays, and stops when they walk away', () => {
    const app = start(() => undefined);
    window.dispatchEvent(new Event('pointerdown'));
    vi.advanceTimersByTime(MIN);
    expect(app.store.data.days[dayKey()]).toBe(MIN);
    vi.advanceTimersByTime(30 * MIN);
    expect(app.store.data.days[dayKey()]).toBeLessThanOrEqual(IDLE_MS + 15_000);
  });

  it('puts the cat to bed when the time is up, but leaves Settings open', () => {
    const app = start((d) => {
      Object.assign(d.settings, { kid: true, dailyLimit: 15 });
      d.days[dayKey()] = 15 * MIN;
    });
    app.render();
    expect(app.main.textContent).toContain('is asleep');
    location.hash = '#/settings';
    app.render();
    expect(app.main.textContent).toBe('the settings');
  });
});

describe('the grown-up corner', () => {
  const app = (kid: boolean) => {
    const m = new Map<string, string>();
    const store = new Store({ getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) });
    store.update((d) => { d.name = 'Parent'; });
    store.addPlayer();
    store.update((d) => { d.name = 'Child'; d.settings.kid = kid; });
    store.switchPlayer('main');
    return { store, go: vi.fn(), render: vi.fn() } as unknown as App;
  };
  const press = (el: HTMLElement, text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent === text)!.click();

  it('asks a sum first when a young learner uses the device, whoever is playing', () => {
    const { el } = grownupsScreen(app(true));
    document.body.replaceChildren(el);
    expect(el.textContent).toContain('Grown-ups only');
    expect(el.textContent).not.toContain('Child');
    const input = el.querySelector('input')!;
    input.value = '1';
    press(el, 'OK');
    expect(el.textContent).toContain('Not quite');
    const [c, d] = el.querySelector('label')!.textContent!.match(/\d+/g)!.map(Number);
    input.value = String(c! + d!);
    press(el, 'OK');
    expect(el.textContent).toContain('Child');
  });

  it('sets a limit for a player who is not the one playing', () => {
    const a = app(true);
    const child = a.store.everyone().find((p) => p.data.name === 'Child')!;
    a.store.updatePlayer(child.id, (d) => { d.settings.dailyLimit = 30; });
    expect(a.store.data.settings.dailyLimit).toBe(0);
    a.store.switchPlayer(child.id);
    expect(a.store.data.settings.dailyLimit).toBe(30);
  });

  it('opens straight away on a device without young learners', () => {
    expect(grownupsScreen(app(false)).el.textContent).toContain('in the last 7 days');
  });
});
