// Browser smoke test: opens every screen and every game of the built app at phone width and fails
// on script errors, empty screens, games that don't start, sideways scrolling, unnamed buttons
// and English left on a Spanish page.
// It also plays a first visit from the welcome screen to a finished round, opens the app offline, and
// has the built-in voice say something.
//
//   npm run build && npm run smoke              check everything
//   npm run smoke -- --shots <dir>              also save a screenshot of each screen
//
// Uses Playwright's own Chromium when it is installed, else the Chrome on the machine (as in CI).
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { preview } from 'vite';

const root = join(import.meta.dirname, '..');
const at = process.argv.indexOf('--shots');
const shots = at > 0 ? (process.argv[at + 1] ?? 'shots') : null;
if (shots) mkdirSync(shots, { recursive: true });

// Read from the source, so a new game or place is covered without touching this file.
const games = readdirSync(join(root, 'src/games'))
  .map((f) => /: GameDef = \{\s*id: '(\w+)'/.exec(readFileSync(join(root, 'src/games', f), 'utf8'))?.[1])
  .filter((id) => id !== undefined);
const stops = [...readFileSync(join(root, 'src/data/journey.ts'), 'utf8').matchAll(/\bid: '(\w+)'/g)].map((m) => m[1]);
const last = stops.at(-1);
const catalog = /GAMES[^=]*= \[([^\]]*)\]/.exec(readFileSync(join(root, 'src/games/index.ts'), 'utf8'))?.[1].match(/\w+/g) ?? [];
if (!games.length || games.length !== catalog.length) throw new Error(`Found ${games.length} games in src/games, but src/games/index.ts lists ${catalog.length}.`);
if (stops.length < 60) throw new Error(`Found only ${stops.length} places in the source.`);

const screens = [
  'map', 'review', 'progress', 'progress/Kana', 'grownups', 'dojo', 'dojo/Kana', 'cats', 'settings', 'passport', 'shop', 'welcome', 'placement', 'who',
  'stop/tokyo', `stop/${last}`, 'stop/hakodate/hakodate', 'lesson/tokyo', 'lesson/hakodate', `lesson/${last}`,
  'travel/hakodate', 'explore/kyoto', 'explore/hakodate', 'trivia/kyoto',
  'play/tokyo/sushi/1', 'play/tokyo/trace/1', 'play/kanazawa/particles/1',
];
// every place, in the normal mode only: they share one layout
const places = stops.flatMap((s) => [`stop/${s}`, `explore/${s}`]);
const routes = [...screens, ...games.flatMap((g) => [1, 2, 3].map((level) => `play/${last}/${g}/${level}`))];

const MODES = {
  normal: {},
  'young learner': { kid: true },
  'larger text': { bigText: true },
  'in Spanish': { language: 'es' },
};

// English that has a Spanish version, so it must not be on a Spanish page. Short phrases could turn up by chance.
const spanish = (await import('../src/i18n/es.ts')).default;
const english = Object.keys(spanish)
  .flatMap((k) => k.replace(/^!/, '').split(/\{(?:#|jp|=)?\}/))
  .map((k) => k.trim())
  .filter((k) => k.length >= 10 && /[A-Za-z]{2}.* [A-Za-z]{2}/.test(k))
  // some words are the same in both
  .filter((k) => !Object.values(spanish).some((v) => v.includes(k)));

const save = (settings) => ({
  v: 1,
  started: true,
  name: 'Tama',
  level: 'N1',
  fish: 500,
  stops: Object.fromEntries(stops.map((s) => [s, 2])),
  stamps: stops,
  // one thing to review from several kinds of practice
  srs: Object.fromEntries(['h:あ', 'k:ア', 'kj:人', 'particle:wa-cat', 'count:hiki:3', 'time:4:30', 'ono:nya', 's:tokyo:0', 'p:hello'].map((id) => [id, { box: 1, due: 0, seen: 1, correct: 1, wrong: 0, last: 0 }])),
  settings: { sound: false, music: false, ...settings },
});

const WIDTH = 360;
const problems = [];
const report = (where, what) => problems.push(`${where}: ${what}`);

const server = await preview({ root, logLevel: 'error', preview: { port: 0, host: '127.0.0.1' } });
const base = server.resolvedUrls.local[0] ?? server.resolvedUrls.network[0];
const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }));

/** A phone-sized page whose script errors are reported against whatever `where()` says is on screen. */
async function open(where, options = {}, seed = null) {
  const context = await browser.newContext({ viewport: { width: WIDTH, height: 740 }, hasTouch: true, isMobile: true, serviceWorkers: 'block', ...options });
  // the same questions every run, so a failure can be repeated and a pass isn't luck
  await context.addInitScript(() => {
    let n = 42;
    Math.random = () => {
      n = (n + 0x6d2b79f5) | 0;
      let t = Math.imul(n ^ (n >>> 15), 1 | n);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  });
  if (seed) await context.addInitScript((s) => { if (!localStorage.getItem('catakana.save.v1')) localStorage.setItem('catakana.save.v1', s); }, JSON.stringify(seed));
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  page.on('pageerror', (e) => report(where(), `script error: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && report(where(), `console error: ${m.text()}`));
  return page;
}

async function visit(page, route, label) {
  const name = route.split('/')[0];
  await page.evaluate((r) => { location.hash = `#/${r}`; }, route);
  const shown = await page.waitForFunction((n) => document.body.dataset.screen === n, name, { timeout: 5000 }).catch(() => null);
  if (!shown) return report(label, `shows "${await page.evaluate(() => document.body.dataset.screen)}" instead`);
  // a game may wait for lazy data (stroke order) before its first question; if none comes, that is reported below
  if (name === 'play') await page.waitForFunction(() => document.querySelector('main .game-body')?.childElementCount, null, { timeout: 5000 }).catch(() => null);
  // whatever the screen does right after it opens (a script error, a jump elsewhere) counts too
  await page.waitForTimeout(250);
  const seen = await page.evaluate(() => {
    const main = document.querySelector('main');
    const named = (b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').trim() || b.title;
    return {
      screen: document.body.dataset.screen,
      text: main.textContent.trim().length,
      game: (main.querySelector('.game-body')?.childElementCount ?? 0) > 0,
      width: document.documentElement.scrollWidth,
      // cards hide what doesn't fit, so this never shows up as sideways scrolling
      cut: [...document.querySelectorAll('.pcard-front')].filter((c) => c.scrollWidth > c.clientWidth || c.scrollHeight > c.clientHeight).map((c) => c.textContent),
      // empty answer slots are blank by design until a tile is placed
      unnamed: [...document.querySelectorAll('button, a')].filter((b) => !named(b) && !b.classList.contains('slot')).map((b) => b.className || b.tagName),
    };
  });
  if (seen.screen !== name) report(label, `left for "${seen.screen}"`);
  else if (['play', 'review'].includes(name) && !seen.game) report(label, 'the game did not start');
  else if (seen.text < 3) report(label, 'the screen is empty');
  // compared with the real width: innerWidth grows with the content on an emulated phone
  if (seen.width > WIDTH + 1) report(label, `scrolls sideways by ${seen.width - WIDTH}px`);
  if (seen.cut.length) report(label, `cards cut off: ${seen.cut.join(', ')}`);
  if (label.startsWith('in Spanish')) {
    const left = await page.evaluate((phrases) => {
      const said = [...document.querySelectorAll('body *')].flatMap((e) => [...['aria-label', 'aria-valuetext', 'title', 'placeholder', 'alt'].map((a) => e.getAttribute(a) ?? ''), ...[...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data)]);
      return said.filter((t) => phrases.some((p) => t.includes(p)));
    }, english);
    if (left.length) report(label, `still in English: ${[...new Set(left)].join(' | ')}`);
  }
  if (seen.unnamed.length) report(label, `buttons without a name: ${[...new Set(seen.unnamed)].join(', ')}`);
  if (shots) await page.screenshot({ path: join(shots, `${label.replace(/\W+/g, '-')}.png`), fullPage: true });
}

async function tour() {
  const queue = Object.entries(MODES).flatMap(([mode, settings]) => {
    // two workers per mode
    const half = Math.ceil(routes.length / 2);
    return [routes.slice(0, half), routes.slice(half)].map((part) => ({ mode, settings, part }));
  });
  for (let i = 0; i < places.length; i += 40) queue.push({ mode: 'normal', settings: {}, part: places.slice(i, i + 40) });
  const worker = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      let label = `${job.mode}, start`;
      const page = await open(() => label, {}, save(job.settings));
      await page.goto(base);
      for (const route of job.part) {
        label = `${job.mode}, ${route}`;
        await visit(page, route, label);
      }
      await page.context().close();
    }
  };
  await Promise.all(Array.from({ length: queue.length }, worker));
}

/** A new player: welcome, travel, first lesson, then one whole round of Sushi Belt. */
async function firstVisit() {
  let step = 'welcome';
  const page = await open(() => `first visit, ${step}`);
  const button = (name) => page.getByRole('button', { name });
  try {
    await page.goto(base);
    await button(/Start the journey/).click();
    step = 'travel';
    await button(/Arrive in/).click();
    step = 'lesson';
    await button(/Start lesson/).first().click();
    await button(/Next/).click();
    step = 'round';
    await page.evaluate(() => { location.hash = '#/play/tokyo/sushi/1'; });
    // tap the first free plate until the round ends (it ends early when the hearts run out)
    const done = page.locator('.results');
    for (let i = 0; i < 12 && !(await done.isVisible()); i++) {
      await page.locator('.belt:not(:has(.right)) .plate').first().or(done).first().click({ force: true });
      // a miss waits for a tap
      const gotIt = button(/Got it/);
      await page.locator('.belt:not(:has(.right)) .plate').first().or(done).or(gotIt).first().waitFor();
      if (await gotIt.isVisible()) await gotIt.click();
      await page.locator('.belt:not(:has(.right)) .plate').first().or(done).first().waitFor();
    }
    await done.waitFor();
    step = 'saved';
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('catakana.save.v1') ?? '{}'));
    if (saved.stats?.rounds !== 1) report('first visit', 'the finished round was not saved');
  } catch (e) {
    report(`first visit, ${step}`, String(e.message).split('\n')[0]);
  }
  await page.context().close();
}

/** Games you type in: Enter on a wrong answer shows why and stays there until the next press. */
async function typedMiss() {
  const page = await open(() => 'typed miss', {}, save({}));
  await page.goto(base);
  for (const game of ['tokyo/typing/1', `${last}/kitchen/3`, `${last}/counting/3`, `${last}/timetable/3`]) {
    try {
      await page.evaluate((g) => { location.hash = `#/play/${g}/review`; }, game);
      const input = page.locator('.game-body input');
      await input.fill('zzz');
      // held down for a moment: the browser repeats the key
      await input.focus();
      await page.keyboard.down('Enter');
      await page.keyboard.down('Enter');
      await page.keyboard.up('Enter');
      const gotIt = page.getByRole('button', { name: /Got it/ });
      await gotIt.waitFor();
      await page.waitForTimeout(100);
      if (!(await gotIt.isVisible())) throw new Error('the explanation was skipped');
      await gotIt.press('Enter');
      await gotIt.waitFor({ state: 'detached' });
    } catch (e) {
      report(`typed miss, ${game}`, String(e.message).split('\n')[0]);
    }
  }
  await page.context().close();
}

/** After one visit the app opens with no network. */
async function offline() {
  const page = await open(() => 'offline', { serviceWorkers: 'allow' });
  try {
    await page.goto(base);
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await page.context().setOffline(true);
    await page.reload();
    await page.getByRole('button', { name: /Start the journey/ }).waitFor();
  } catch (e) {
    report('offline', String(e.message).split('\n')[0]);
  }
  await page.context().close();
}

/** The built-in voice (this browser has no Japanese one) plays its clips, online and then offline. */
async function voice() {
  const page = await open(() => 'voice', { serviceWorkers: 'allow' }, save({ speech: true }));
  await page.addInitScript(() => {
    window.said = [];
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (this.src.startsWith('blob:')) this.addEventListener('ended', () => window.said.push(this.duration), { once: true });
      return play.call(this);
    };
  });
  try {
    await page.goto(`${base}#/settings`);
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    for (const offlineNow of [false, true]) {
      if (offlineNow) {
        await page.context().setOffline(true);
        await page.reload();
      }
      await page.getByRole('button', { name: 'Test voice' }).click();
      await page.waitForFunction(() => window.said.length > 0);
      const seconds = await page.evaluate(() => window.said[0]);
      if (!(seconds > 0.4 && seconds < 4)) report('voice', `konnichiwa lasted ${seconds}s`);
    }
  } catch (e) {
    report('voice', String(e.message).split('\n')[0]);
  }
  await page.context().close();
}

const began = Date.now();
try {
  await Promise.all([tour(), firstVisit(), typedMiss(), offline(), voice()]);
} finally {
  await browser.close();
  await server.close();
}
const visits = routes.length * Object.keys(MODES).length + places.length;
if (problems.length) {
  console.error(`✗ ${problems.length} problem${problems.length === 1 ? '' : 's'}:\n${[...new Set(problems)].map((p) => `  ${p}`).join('\n')}`);
  process.exitCode = 1;
} else {
  console.log(`✓ ${visits} screens (${routes.length} in ${Object.keys(MODES).length} modes, ${places.length} for places), a first visit, offline and the built-in voice, in ${Math.round((Date.now() - began) / 1000)}s`);
}
