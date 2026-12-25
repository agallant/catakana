import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDLE_MS, addPlayTime, allowMore, backedUp, backupDue, remindLater, timeLeft, week } from '../src/core/playtime';
import { Store, dayKey, defaultSave } from '../src/core/store';
import { App } from '../src/ui/app';
import { grownupsScreen, restScreen } from '../src/screens/grownups';
import { h } from '../src/ui/dom';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;

describe('play time', () => {
  it('adds up per day and forgets days over a month old, however few there are', () => {
    const d = defaultSave();
    addPlayTime(d, MIN, new Date(2026, 0, 1, 12));
    addPlayTime(d, MIN, new Date(2026, 1, 3, 12));
    expect(Object.keys(d.days)).toEqual(['2026-01-01', '2026-02-03']);
    addPlayTime(d, 2 * MIN, new Date(2026, 1, 5, 12));
    expect(d.days).toEqual({ '2026-02-03': MIN, '2026-02-05': 2 * MIN });
  });
  it('shares time out when midnight passes', () => {
    const d = defaultSave();
    addPlayTime(d, 15_000, new Date(2026, 2, 1, 0, 0, 5));
    expect(d.days).toEqual({ '2026-02-28': 10_000, '2026-03-01': 5_000 });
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
    d.days[dayKey()] = 37 * MIN;
    allowMore(d);
    expect(timeLeft(d)).toBe(10 * MIN);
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

describe('play time in the app', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(2026, 4, 5, 18) });
    localStorage.clear();
    location.hash = '';
  });
  afterEach(() => vi.useRealTimers());

  const start = (set: Partial<ReturnType<typeof defaultSave>['settings']> = {}, played = 0) => {
    const d = defaultSave();
    d.started = true;
    Object.assign(d.settings, set);
    if (played) d.days[dayKey()] = played;
    localStorage.setItem('catakana.save.v1', JSON.stringify(d));
    const app = new App(document.body.appendChild(document.createElement('div')));
    app.register('map', () => ({ el: h('p', null, 'the map') }));
    app.register('rest', restScreen);
    window.dispatchEvent(new Event('pointerdown'));
    return app;
  };
  const stored = () => JSON.parse(localStorage.getItem('catakana.save.v1')!) as ReturnType<typeof defaultSave>;

  it('keeps what another tab saved', () => {
    const app = start();
    const other = new Store();
    other.update((d) => { d.xp = 500; });
    vi.advanceTimersByTime(MIN);
    expect(stored().xp).toBe(500);
    // both tabs' time counts
    expect(stored().days[dayKey()]).toBeGreaterThanOrEqual(MIN);
    expect(app.store.data.days).toEqual(stored().days);
  });

  it('and nothing a tab does undoes progress made in another', () => {
    const app = start();
    const d = app.store.data;
    const before = d.fish;
    new Store().addRewards(5, 500);
    app.store.addRewards(7, 1);
    expect([stored().fish, stored().xp]).toEqual([before + 12, 501]);
    // screens that hold on to the save see it too
    expect(app.store.data).toBe(d);
  });

  it('still counts when the device has no room to save', () => {
    const app = start();
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
    vi.advanceTimersByTime(MIN);
    full.mockRestore();
    expect(app.store.data.days[dayKey()]).toBe(MIN);
    // and catches up once there is room again
    vi.advanceTimersByTime(15_000);
    expect(stored().days[dayKey()]).toBe(MIN + 15_000);
    vi.advanceTimersByTime(15_000);
    expect(stored().days[dayKey()]).toBe(MIN + 30_000);
  });

  it('keeps a limit and extra time chosen while the device is full', () => {
    const app = start({ kid: true });
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
    app.store.update((d) => { d.settings.dailyLimit = 15; allowMore(d); });
    const allowed = timeLeft(app.store.data)!;
    vi.advanceTimersByTime(30_000);
    expect(timeLeft(app.store.data)).toBe(allowed - 30_000);
    full.mockRestore();
    vi.advanceTimersByTime(15_000);
    expect(stored().settings.dailyLimit).toBe(15);
    expect(timeLeft(stored())).toBe(allowed - 45_000);
    // and from then on another tab's choice counts again
    new Store().update((d) => { d.settings.dailyLimit = 30; });
    vi.advanceTimersByTime(15_000);
    expect(app.store.data.settings.dailyLimit).toBe(30);
  });

  it('puts changes made while the device was full on top of what another tab saved since', () => {
    const app = start({ kid: true });
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
    app.store.update((d) => { d.settings.dailyLimit = 15; });
    vi.advanceTimersByTime(MIN);
    full.mockRestore();
    new Store().update((d) => { d.xp = 500; });
    vi.advanceTimersByTime(15_000);
    expect(stored().xp).toBe(500);
    expect(stored().settings.dailyLimit).toBe(15);
    expect(stored().days[dayKey()]).toBe(MIN + 15_000);
  });

  it('keeps extra time on the day it was allowed, even if it is saved later', () => {
    const app = start({ kid: true, dailyLimit: 15 }, 15 * MIN);
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
    const day = dayKey();
    app.store.update(allowMore);
    full.mockRestore();
    vi.setSystemTime(Date.now() + 24 * 60 * MIN);
    new Store().addRewards(1, 1);
    app.store.sync();
    expect(dayKey()).not.toBe(day);
    expect(stored().extra).toEqual({ day, minutes: 10 });
  });

  it('buys a thing once, whichever tab gets there first', () => {
    const app = start();
    app.store.update((d) => { d.fish = 30; });
    expect(new Store().buy('owned', 'x', 20)).toBe(true);
    expect(app.store.buy('owned', 'x', 20)).toBe(false);
    expect(app.store.buy('owned', 'y', 20)).toBe(false);
    expect([stored().fish, stored().owned]).toEqual([10, ['x']]);
  });

  it('never charges later for something it refused to sell', () => {
    const app = start();
    app.store.update((d) => { d.fish = 5; });
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
    expect(app.store.buy('owned', 'x', 20)).toBe(false);
    full.mockRestore();
    new Store().addRewards(30, 0);
    app.store.sync();
    expect([stored().fish, stored().owned]).toEqual([35, []]);
  });

  it('keeps a restored backup or an erased save that the device had no room for', () => {
    const app = start();
    const other = new Store();
    const backup = JSON.stringify({ app: 'catakana', save: { ...app.store.data, xp: 900, fish: 1 } });
    const change = [() => expect(app.store.importJson(backup)).toBe(true), () => app.store.reset()];
    for (const [i, xp] of [900, 0].entries()) {
      const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
      change[i]!();
      full.mockRestore();
      other.addRewards(0, 7);
      app.store.addRewards(3, 0);
      expect(stored().xp).toBe(xp);
      expect(stored().fish).toBe(app.store.data.fish);
    }
  });

  it('saves pending changes and notices more time while the cat is asleep', () => {
    const app = start({ kid: true, dailyLimit: 15 }, 15 * MIN);
    app.render();
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
    app.store.update((d) => { d.settings.bigText = true; });
    full.mockRestore();
    new Store().update(allowMore);
    vi.advanceTimersByTime(15_000);
    expect(app.main.textContent).toBe('the map');
    expect(stored().settings.bigText).toBe(true);
  });

  it('wakes the cat when a grown-up allows more time in another tab', () => {
    const app = start({ kid: true, dailyLimit: 15 }, 15 * MIN);
    app.render();
    expect(app.main.textContent).toContain('is asleep');
    new Store().update(allowMore);
    vi.advanceTimersByTime(15_000);
    expect(app.main.textContent).toBe('the map');
  });

  it('is not undone by turning the clock back', () => {
    const app = start();
    vi.advanceTimersByTime(MIN);
    vi.setSystemTime(new Date(2026, 4, 5, 17));
    vi.advanceTimersByTime(MIN);
    expect(app.store.data.days[dayKey()]).toBe(2 * MIN);
  });

  it('goes to whoever was playing when players change', () => {
    const app = start();
    app.store.update((d) => { d.name = 'First'; });
    vi.advanceTimersByTime(13_000);
    app.store.addPlayer();
    app.store.update((d) => { d.started = true; d.name = 'Second'; });
    vi.advanceTimersByTime(2_000);
    const minutes = Object.fromEntries(app.store.everyone().map((p) => [p.data.name, p.data.days[dayKey()]]));
    expect(minutes).toEqual({ First: 13_000, Second: 2_000 });
  });

  it('wakes the cat on the next day without a grown-up', () => {
    const app = start({ kid: true, dailyLimit: 15 }, 15 * MIN);
    app.render();
    expect(app.main.textContent).toContain('is asleep');
    // a grown-up can still get to the settings
    expect([...app.main.querySelectorAll('button')].some((b) => b.textContent === '⚙️ Settings')).toBe(true);
    vi.advanceTimersByTime(5 * 60 * MIN);
    expect(app.main.textContent).toContain('is asleep');
    vi.advanceTimersByTime(2 * 60 * MIN);
    expect(app.main.textContent).toBe('the map');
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

  describe('backups', () => {
    beforeEach(() => {
      vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined }));
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    });
    afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

    it('count only once the file is said to be saved', () => {
      const a = app(false);
      const { el } = grownupsScreen(a);
      press(el, '💾 Save a backup');
      expect(a.store.data.backup.at).toBe(0);
      press(el, 'No');
      expect(el.textContent).not.toContain('Did the backup file save?');
      expect(a.store.data.backup.at).toBe(0);
      press(el, '💾 Save a backup');
      press(el, 'Yes, it’s saved');
      expect(a.store.everyone().every((p) => p.data.backup.at > 0)).toBe(true);
    });

    it('say so when a player cannot be read, instead of leaving them out', () => {
      const a = app(false);
      const alert = vi.spyOn(window, 'alert').mockImplementation(() => undefined);
      vi.spyOn(a.store, 'everyone').mockReturnValue([{ id: 'main', data: a.store.data }]);
      vi.spyOn(a.store, 'exportAllJson').mockReturnValue(null);
      const { el } = grownupsScreen(a);
      press(el, '💾 Save a backup');
      expect(alert).toHaveBeenCalledOnce();
      expect(el.textContent).not.toContain('Did the backup file save?');
    });
  });
});
