import { allowRecognition } from '../core/speech';
import { breakDue } from '../core/kid';
import { LANGUAGES, deviceLanguage, language, setLanguage, tr, type Language } from '../i18n';
import { IDLE_MS, addPlayTime, timeLeft } from '../core/playtime';
import { Store, level, type SaveData } from '../core/store';
import { cancelSpeech, configureAudio, onSpeechFailed, sfx } from '../core/audio';
import { music, themeFor } from '../core/music';
import { h } from './dom';
import { catSvg } from './cat';
import { checkAchievements, onUnlock, type Unlock } from '../core/progress';

export type Route = { name: string; params: string[] };

export interface Screen {
  el: HTMLElement;
  /** called when navigating away */
  dispose?(): void;
}

export type ScreenFactory = (app: App, params: string[]) => Screen;

export class App {
  readonly store = new Store();
  readonly main = h('main', { class: 'main', id: 'main' });
  readonly hud = h('header', { class: 'hud' });
  readonly nav = h('nav', { class: 'nav' });
  readonly toasts = h('div', { class: 'toasts', 'aria-live': 'polite' });
  /** the place you are visiting (a stop id); lessons and games happen there, whatever your level */
  place = '';
  private current: Screen | null = null;
  /** the cat is asleep: a daily limit has been reached */
  private resting = false;
  /** ask "Who's playing?" once per visit when the device has more than one player */
  private askWho = false;
  /** where the visit began, so a deep link survives the "Who's playing?" question */
  private resume = '';
  private routes = new Map<string, ScreenFactory>();
  private chrome = new Set<string>(['map', 'dojo', 'cats', 'settings', 'stop', 'explore', 'passport', 'shop', 'progress']);

  /** resolves once the player's language is loaded; without its file the app starts in English */
  readonly ready: Promise<boolean | null>;

  constructor(readonly root: HTMLElement) {
    this.askWho = this.store.players().length > 1;
    this.applySettings();
    this.ready = setLanguage(App.languageOf(this.store.data.settings));
    let player = this.store.playerId;
    this.store.subscribe(() => {
      const before = language();
      this.applySettings();
      // another player may read another language
      const wanted = App.languageOf(this.store.data.settings);
      const someoneElse = player !== this.store.playerId;
      player = this.store.playerId;
      // asked for even if it is the current one, so that a language the last player was still loading is dropped
      if (someoneElse || wanted !== language()) void setLanguage(wanted).then((ok) => ok && wanted !== before && this.render());
      this.renderHud();
    });
    root.replaceChildren(this.hud, this.main, this.nav, this.toasts);
    onUnlock((u) => this.toast(u));
    onSpeechFailed(() => this.speechNotice());
    void this.ready.then(() => checkAchievements(this.store));
    window.addEventListener('hashchange', () => this.render());
    this.watchPlayTime();
  }

  /** The language this player reads: their choice, else the device's. */
  static languageOf(s: SaveData['settings']): Language {
    return Object.hasOwn(LANGUAGES, s.language) ? (s.language as Language) : deviceLanguage();
  }

  private applySettings(): void {
    const s = this.store.data.settings;
    configureAudio({ sound: s.sound, speech: s.speech, rate: s.speechRate, builtinVoice: s.builtinVoice });
    music.configure({ on: s.music, volume: s.musicVolume });
    document.documentElement.classList.toggle('reduce-motion', s.reduceMotion);
    document.documentElement.classList.toggle('kid', s.kid);
    document.documentElement.classList.toggle('big-text', s.bigText);
    allowRecognition(!s.kid);
    this.watchBreaks(s.kid);
  }

  /** Count time while the app is on screen and somebody is using it, and warn before a daily limit runs out. */
  private watchPlayTime(): void {
    const TICK = 15_000;
    // not the time of day, which can be changed or jump
    const clock = (): number => performance.now();
    let active = clock();
    let last = clock();
    const touch = (): void => { active = clock(); };
    for (const e of ['pointerdown', 'keydown'] as const) window.addEventListener(e, touch, { passive: true });
    const count = (): void => {
      const now = clock();
      // a device that slept wakes up with one long gap: count one tick at most
      const ms = Math.min(now - last, TICK);
      last = now;
      if (document.hidden || this.resting || !this.store.data.started || now - active > IDLE_MS) return;
      const before = timeLeft(this.store.data);
      this.store.note((d, at) => addPlayTime(d, ms, new Date(at)));
      const left = timeLeft(this.store.data);
      const WARN = 3 * 60_000;
      if (before !== null && left !== null && before > WARN && left <= WARN) this.toast({ kind: 'quest', emoji: '🥱', label: `${this.store.data.name} is getting sleepy: 3 minutes left today.` });
    };
    // a new day has begun, or another tab allowed more time
    const wakeUp = (): void => {
      if (!this.resting) return;
      this.store.sync();
      if (timeLeft(this.store.data) !== 0) this.render();
    };
    window.setInterval(() => { count(); wakeUp(); }, TICK);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) wakeUp(); });
    this.store.beforeLeave = count;
  }

  /** The screens still open once a young learner's time for today is up. */
  private static readonly AFTER_HOURS = new Set(['who', 'settings', 'grownups', 'welcome']);

  private breakTimer: number | undefined;
  private breakSince = Date.now();

  /** Young learners get a gentle "time for a break?" nudge after every 20 minutes of play. */
  private watchBreaks(on: boolean): void {
    if (!on) {
      window.clearInterval(this.breakTimer);
      this.breakTimer = undefined;
      return;
    }
    if (this.breakTimer !== undefined) return;
    this.breakSince = Date.now();
    this.breakTimer = window.setInterval(() => {
      if (!breakDue(this.breakSince, Date.now())) return;
      this.breakSince = Date.now();
      this.toast({ kind: 'quest', emoji: '😴', label: `${this.store.data.name} is sleepy. Time for a stretch and a drink of water?` });
    }, 30_000);
  }

  /** Slide-in notification for quest completions and achievements. */
  toast(u: Unlock): void {
    this.slideIn(u.kind, u.emoji, u.label, 3200);
    sfx.fanfare();
  }

  private slideIn(kind: string, emoji: string, label: string, ms: number): void {
    const t = h('div', { class: `toast toast-${kind}` }, h('span', { class: 'toast-emoji' }, emoji), h('span', null, label));
    this.toasts.appendChild(t);
    window.setTimeout(() => t.classList.add('out'), ms);
    window.setTimeout(() => t.remove(), ms + 500);
  }

  private speechNoticeAt = -Infinity;

  /** Some games speak after every answer: say that it isn't working now and then, not every time. */
  private speechNotice(): void {
    if (performance.now() - this.speechNoticeAt < 20_000) return;
    this.speechNoticeAt = performance.now();
    this.slideIn('notice', '🔇', 'That couldn’t be played. If this device has no Japanese voice, go online once to download the built-in one.', 6000);
  }

  register(name: string, f: ScreenFactory): void {
    this.routes.set(name, f);
  }

  go(path: string): void {
    if (location.hash === `#/${path}`) this.render();
    else location.hash = `#/${path}`;
  }

  /** The page the visit began on, once, for a player who has already started. */
  takeResume(): string {
    const path = this.resume;
    this.resume = '';
    return path;
  }

  route(): Route {
    const raw = location.hash.replace(/^#\/?/, '');
    const [name = '', ...params] = raw.split('/').map(decodeURIComponent);
    return { name: name || (this.store.data.started ? 'map' : 'welcome'), params };
  }

  render(): void {
    if (this.askWho) {
      this.askWho = false;
      if (this.route().name !== 'who') {
        this.resume = location.hash.replace(/^#\/?/, '');
        return this.go('who');
      }
    }
    const { name: asked, params } = this.route();
    const name = timeLeft(this.store.data) === 0 && !App.AFTER_HOURS.has(asked) ? 'rest' : asked;
    this.resting = name === 'rest';
    const f = this.routes.get(name) ?? this.routes.get('map')!;
    this.current?.dispose?.();
    cancelSpeech();
    this.current = f(this, params);
    this.main.replaceChildren(this.current.el);
    music.play(themeFor(name, params));
    const chrome = this.chrome.has(name);
    this.hud.hidden = !chrome;
    this.nav.hidden = !chrome;
    document.body.dataset.screen = name;
    if (chrome) {
      this.renderHud();
      this.renderNav(name);
    }
    window.scrollTo(0, 0);
  }

  renderHud(): void {
    const d = this.store.data;
    const lv = level(d.xp);
    this.hud.replaceChildren(
      h('button', { class: 'hud-cat', onClick: () => this.go('cats'), 'aria-label': 'My cat' }, catSvg(d.look, 'happy', 44)),
      h(
        'div',
        { class: 'hud-lvl' },
        h('div', { class: 'hud-name' }, `${d.name} · Lv ${lv.level}`),
        h('div', { class: 'xpbar', role: 'progressbar', 'aria-valuenow': lv.into, 'aria-valuemax': lv.need }, h('div', { class: 'xpfill', style: `width:${Math.round((lv.into / lv.need) * 100)}%` })),
      ),
      h('div', { class: 'hud-stat', title: 'Day streak' }, `🔥 ${d.streak}`),
      h('button', { class: 'hud-stat', title: 'Fish — spend them at the market', onClick: () => this.go('shop') }, `🐟 ${d.fish}`),
      h('button', { class: 'hud-gear', onClick: () => this.go('settings'), 'aria-label': 'Settings' }, '⚙️'),
    );
  }

  renderNav(active: string): void {
    const items: [string, string, string][] = [
      ['map', '🗾', 'Journey'],
      ['dojo', '🐾', 'Practice'],
      ['shop', '🏮', 'Market'],
      ['passport', '📕', 'Passport'],
      ['cats', '😺', 'Cats'],
    ];
    this.nav.setAttribute('aria-label', tr('Main'));
    this.nav.replaceChildren(
      ...items.map(([r, icon, label]) =>
        h(
          'button',
          {
            class: `nav-btn ${active === r || (r === 'map' && (active === 'stop' || active === 'explore' || active === 'progress')) ? 'active' : ''}`,
            onClick: () => {
              sfx.tap();
              this.go(r);
            },
            'aria-current': active === r ? 'page' : undefined,
          },
          h('span', { class: 'nav-ico', 'aria-hidden': 'true' }, icon),
          h('span', null, label),
        ),
      ),
    );
  }
}
