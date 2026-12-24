# Catakana 🐱🗾

Learn Japanese with cats! Play a travelling cat exploring Japan — learn hiragana, katakana, then words, kanji and
more, from complete beginner up to JLPT N1 — through repeatable cat-themed minigames.

- **Play it now: <https://agallant.github.io/catakana/>** (on a phone, use “Add to Home Screen” to install it).
- Runs entirely in the browser (TypeScript + Vite), installable as a PWA and fully offline.
- Mobile-first: works on phones, tablets and desktop.
- Roadmap: [docs/ROADMAP.md](docs/ROADMAP.md)

## For families and shared devices

- **Young learner mode** (welcome screen or Settings) is the same game with calmer rules: no game-over, bigger
  buttons and text, kana help always on, smaller daily quests, a break reminder every 20 minutes, and a grown-up
  sum before backups, restoring, erasing, adding or removing players, or switching the mode off.
- **Levels**: every place is open from the start. Pick a study level (Kana, N5, N4, N3, N2 or N1) on the map or at any place, and the lessons and games there come from that level's own track. A harder level never skips a place; the placement test (any time, from Settings or the map) just suggests where to start.
- **Players**: up to six players per device, each with their own cat, progress and settings. The app asks who is
  playing when it opens. Add, switch and remove players in Settings.
- **Languages**: menus and instructions in English and Spanish, following the device (Settings → Language). Text is written
  in English in the code and translated where it reaches the page; `src/i18n/index.ts` explains how, and
  `tests/i18n.test.ts` fails when a translation is missing.
- **Built-in voice**: devices with no Japanese voice of their own use recordings that ship with the app, downloaded one
  level at a time when first needed and then kept for offline use. How they are made: `scripts/voice/README.md`.
- **Grown-up corner** (Settings): minutes played per day for each player, an optional daily limit for young learners,
  and backups. The app also suggests a backup once a month.
- **Larger text and buttons** is a separate setting for anyone who wants the roomier layout.
- **Music**: a soft, koto-like tune on the menus and at each place, different for every region and every place on the map. Lessons and games are silent so listening practice stays clear. Turn it off (or down) in Settings or from the Journey screen. It is made on the device, so there is nothing to download.
- **Privacy**: no accounts and no tracking. Progress is stored only in the browser on the device. “Export” saves a
  backup file (“Export everyone” saves all players). Importing a single backup replaces the current player's
  progress; importing an “everyone” file adds those players as new ones without changing anyone already there.
- Speaking games that listen use the browser's speech recognition, which many browsers send to an online
  service. Young learner mode turns that off.

## Develop

```sh
npm install
npm run dev        # http://localhost:5173/
npm run check      # typecheck + lint + tests
npm run build      # production build into dist/
npm run smoke      # open every screen of that build in headless Chrome
```

Every change lands as a pull request into `main`, reviewed by [CodeRabbit](https://coderabbit.ai) and gated on
CI, CodeQL, zizmor, Dependency review and a Lighthouse mobile audit of the PR preview
(`https://agallant.github.io/catakana/pr-preview/pr-<N>/`). Merging to `main` deploys to the `gh-pages` branch
(GitHub Pages). See [CLAUDE.md](CLAUDE.md) for the workflow.

## Credits

- Stroke-order data: [KanjiVG](https://kanjivg.tagaini.net) © Ulrich Apel, licensed
  [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/). The derived file
  `src/data/strokes.json` is distributed under the same license (regenerate with `scripts/fetch-strokes.mjs`).
