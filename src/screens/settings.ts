import type { App, Screen } from '../ui/app';
import { h, raw, say } from '../ui/dom';
import { hasDeviceVoice, speak, sfx } from '../core/audio';
import { allPackBytes, prepareVoice } from '../core/builtin-voice';
import { LEVELS } from '../data/journey';
import { Store, type FuriganaMode } from '../core/store';
import { applyKidPreset, checkGate, makeGate } from '../core/kid';
import { LANGUAGES, language, setLanguage, tr, type Language } from '../i18n';
import { backupButton } from '../ui/backup';
import { backedUp } from '../core/playtime';
import { BUILD_LABEL, BUILD_SHA } from '../core/build';

/** Ask a quick sum before anything a child should not do alone. */
function grownUp(app: App): boolean {
  if (!app.store.data.settings.kid) return true;
  const g = makeGate();
  return checkGate(g, prompt(tr(g.question)));
}

/** The language of menus and instructions. */
function languageSection(app: App): HTMLElement {
  const status = h('small', { role: 'status' });
  const choose = async (lang: Language): Promise<void> => {
    const player = app.store.playerId;
    const ok = await setLanguage(lang);
    // another language was chosen, or another player took over, while this one was loading
    if (ok === null || app.store.playerId !== player) return;
    if (!ok) return say(status, 'That language could not be loaded. Are you online?');
    app.store.update((s) => { s.settings.language = lang; });
    app.render();
  };
  const chips = Object.entries(LANGUAGES).map(([id, name]) => h('button', { class: `chip ${id === language() ? 'on' : ''}`, lang: id, 'aria-pressed': String(id === language()), onClick: () => void choose(id as Language) }, name));
  return h(
    'div',
    { class: 'setting col' },
    h('span', null, 'Language'),
    h('div', { class: 'chips' }, chips),
    language() === 'en' ? null : h('small', null, 'For menus and instructions. Word meanings, stories and grammar notes are in English for now.'),
    status,
  );
}

/** Which Japanese voice speaks, with a test and a way to have the built-in one ready for a trip. */
function voiceSection(app: App): { el: HTMLElement; dispose: () => void } {
  const el = h('div', { class: 'setting col' });
  const status = h('small', { role: 'status' });
  let shown: boolean | null = null;
  // some browsers list their voices only after a moment
  const draw = (): void => {
    if (shown === hasDeviceVoice()) return;
    shown = hasDeviceVoice();
    const focused = el.contains(document.activeElement);
    el.replaceChildren(...voiceControls(app, shown, status, draw));
    if (focused) el.querySelector('button')?.focus();
  };
  draw();
  const voices = typeof speechSynthesis === 'undefined' ? null : speechSynthesis;
  voices?.addEventListener?.('voiceschanged', draw);
  return { el, dispose: () => voices?.removeEventListener?.('voiceschanged', draw) };
}

function voiceControls(app: App, found: boolean, status: HTMLElement, refresh: () => void): HTMLElement[] {
  const builtin = app.store.data.settings.builtinVoice;
  const choose = (on: boolean) => () => {
    app.store.update((s) => { s.settings.builtinVoice = on; });
    app.render();
  };
  const chip = (label: string, on: boolean, value: boolean): HTMLElement => h('button', { class: `chip ${on ? 'on' : ''}`, 'aria-pressed': String(on), onClick: choose(value) }, label);
  const test = async (): Promise<void> => {
    sfx.meow();
    say(status, '');
    if (!(await speak('こんにちは', { quiet: true }))) say(status, app.store.data.settings.speech ? 'The voice could not be loaded. Are you online?' : 'Spoken Japanese is turned off above.');
    refresh(); // the test may have shown that the device’s voice doesn’t work
  };
  const size = `${Math.round(allPackBytes() / 1e6)} MB`;
  const download = async (): Promise<void> => {
    let done = 0;
    for (const level of LEVELS) {
      say(status, `Downloading… ${done} of ${LEVELS.length} levels`);
      if (!(await prepareVoice(level))) return void (say(status, 'The download stopped. Check the connection and the free space, then try again.'));
      done++;
    }
    say(status, 'All the voice files are on this device ✔');
  };
  return [
    h('span', null, 'Japanese voice'),
    found
      ? h('div', { class: 'chips' }, chip('This device’s voice', !builtin, false), chip('Built-in voice', builtin, true))
      : h('small', null, 'This device has no Japanese voice, so Catakana uses its own. It downloads the clips for a level the first time you need them.'),
    h(
      'div',
      { class: 'row' },
      h('button', { class: 'btn ghost', onClick: () => void test() }, '🔊 Test voice'),
      builtin || !found ? h('button', { class: 'btn ghost', onClick: () => void download() }, `Download all for offline (${size})`) : null,
    ),
    status,
  ];
}

export function settingsScreen(app: App): Screen {
  const voice = voiceSection(app);
  const d = app.store.data;
  const toggle = (label: string, key: 'sound' | 'music' | 'speech' | 'romaji' | 'reduceMotion' | 'bigText') =>
    h('label', { class: 'setting' }, h('span', null, label), h('input', { type: 'checkbox', checked: d.settings[key], onChange: (e: Event) => app.store.update((s) => { s.settings[key] = (e.target as HTMLInputElement).checked; }) }));
  const furi = (['always', 'tap', 'off'] as FuriganaMode[]).map((m) =>
    h('button', { class: `chip ${d.settings.furigana === m ? 'on' : ''}`, onClick: () => { app.store.update((s) => { s.settings.furigana = m; }); app.render(); } }, { always: 'Always', tap: 'Tap to show', off: 'Off' }[m]),
  );
  const el = h(
    'div',
    { class: 'screen settings' },
    h('h2', null, '⚙️ Settings'),
    playersSection(app),
    h('div', { class: 'setting col' }, h('strong', null, '👪 Grown-up corner'), h('small', null, 'How long everyone plays, a daily limit for young learners, and backups.'), h('button', { class: 'btn ghost', onClick: () => app.go('grownups') }, 'Open the grown-up corner')),
    toggle('Sound effects', 'sound'),
    toggle('Music (menus and places; lessons and games are quiet)', 'music'),
    h('label', { class: 'setting' }, h('span', null, 'Music volume'), h('input', { type: 'range', min: '0', max: '1', step: '0.05', value: d.settings.musicVolume, 'aria-label': 'Music volume', onChange: (e: Event) => app.store.update((s) => { s.settings.musicVolume = Number((e.target as HTMLInputElement).value); }) })),
    toggle('Japanese voice (text-to-speech)', 'speech'),
    toggle('Show romaji', 'romaji'),
    toggle('Larger text and buttons', 'bigText'),
    toggle('Reduce motion', 'reduceMotion'),
    h(
      'label',
      { class: 'setting' },
      h('span', null, '🧒 Young learner mode', h('br'), h('small', null, 'Bigger buttons, no game-over, kana help always on, a grown-up check for backups and erasing, no online speech recognition, and a break reminder every 20 minutes.')),
      h('input', {
        type: 'checkbox',
        checked: d.settings.kid,
        onChange: (e: Event) => {
          const on = (e.target as HTMLInputElement).checked;
          if (!on && !grownUp(app)) return void app.render();
          app.store.update((s) => { if (on) applyKidPreset(s.settings); else s.settings.kid = false; });
          app.render();
        },
      }),
    ),
    h('label', { class: 'setting' }, h('span', null, 'Voice speed'), h('input', { type: 'range', min: '0.5', max: '1.2', step: '0.05', value: d.settings.speechRate, onChange: (e: Event) => app.store.update((s) => { s.settings.speechRate = Number((e.target as HTMLInputElement).value); }) })),
    h('div', { class: 'setting col' }, h('span', null, 'Furigana (reading aids over kanji)'), h('div', { class: 'chips' }, furi)),
    languageSection(app),
    voice.el,
    h(
      'div',
      { class: 'setting col' },
      h('strong', null, '🧭 Placement test'),
      h('small', null, 'Already know some Japanese? Check where you stand and skip ahead. It can only move you forward, never take progress away.'),
      h('button', { class: 'btn ghost', onClick: () => app.go('placement') }, 'Take the placement test'),
    ),
    h('div', { class: 'setting col' }, h('strong', null, 'Your progress'), h('small', null, d.settings.kid ? `⭐ ${d.stats.correct} right answers` : `${d.stats.correct} right · ${d.stats.wrong} wrong · ${d.stats.rounds} rounds played`), h('small', null, 'Saved only on this device.')),
    h(
      'div',
      { class: 'setting col' },
      h('strong', null, 'Backup'),
      h('small', null, 'Progress lives only on this device. Save a backup file to move it to another device.'),
      h(
        'div',
        { class: 'row' },
        backupButton(app, { label: '💾 Export progress', everyone: false, allowed: () => grownUp(app) }),
        app.store.players().length > 1
          ? backupButton(app, { label: '💾 Export everyone', everyone: true, allowed: () => grownUp(app) })
          : null,
        importButton(app),
      ),
    ),
    h('button', { class: 'btn danger', onClick: () => { if (grownUp(app) && confirm(tr(`Erase ${app.store.data.name}’s progress? Other players on this device are not affected.`))) { app.store.reset(); app.go('welcome'); } } }, 'Erase progress'),
    h('p', { class: 'hint' }, 'Catakana · works offline · made with 🐾'),
    h('p', { class: 'hint' }, 'Built-in voice: HTS Voice “Mei” © 2009–2013 Nagoya Institute of Technology, ', h('a', { href: 'https://creativecommons.org/licenses/by/3.0/', target: '_blank', rel: 'noopener' }, 'CC BY 3.0'), '.'),
    h('p', { class: 'hint' }, `Build ${BUILD_LABEL} · ${BUILD_SHA}`),
    h('p', { class: 'hint' }, 'Stroke order data from KanjiVG © Ulrich Apel (CC BY-SA 3.0).'),
  );
  return { el, dispose: voice.dispose };
}

/** Each child (or grown-up) gets their own cat and progress on a shared device. */
function playersSection(app: App): HTMLElement {
  const store = app.store;
  const rows0 = store.players();
  const rows = rows0.map((p) =>
    h(
      'div',
      { class: 'row' },
      h('span', null, raw(`🐱 ${p.name}${p.active ? ' ✔' : ''}`)),
      p.active
        ? null
        : h('button', { class: 'btn ghost small', onClick: () => { store.switchPlayer(p.id); app.go(store.data.started ? 'map' : 'welcome'); } }, 'Play as'),
      rows0.length > 1
        ? h('button', { class: 'btn ghost small', onClick: () => removePlayer(app, p.id, p.name, p.active) }, 'Remove')
        : null,
    ),
  );
  return h(
    'div',
    { class: 'setting col' },
    h('strong', null, 'Players'),
    h('small', null, 'Everyone on this device gets their own cat and progress. Backups and erasing apply to the cat who is playing now.'),
    ...rows,
    h('button', { class: 'btn ghost small', onClick: () => { if (!grownUp(app)) return; if (store.addPlayer()) app.go('welcome'); else alert(tr('This device already has the most players it can hold.')); } }, '➕ Add a player'),
  );
}

function removePlayer(app: App, id: string, name: string, active: boolean): void {
  if (!grownUp(app)) return;
  if (!confirm(tr(`Remove ${name} and all of their progress? This cannot be undone.`))) return;
  if (!app.store.removePlayer(id)) return;
  if (active) app.go(app.store.data.started ? 'map' : 'welcome');
  else app.render();
}

async function importSave(app: App, e: Event): Promise<void> {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  // clear the picker so choosing the same file again (after a failed check or a cancel) still fires `change`
  input.value = '';
  if (!file || !grownUp(app)) return;
  const text = await file.text();
  if (Store.isAllBackup(text)) {
    if (!confirm(tr('Add the players in this backup to this device? Nobody already here is changed.'))) return;
    const n = app.store.importAllJson(text);
    if (n > 0) {
      alert(tr(`Added ${n} player${n === 1 ? '' : 's'}.`));
      app.render();
    } else alert(tr('Nothing was added. The file may not be a Catakana backup, this device may already have the most players it can hold, or it may be out of space.'));
    return;
  }
  if (!confirm(tr('Replace the progress on this device with this backup?'))) return;
  if (app.store.importJson(text)) {
    app.store.update(backedUp);
    app.go('map');
  }
  else alert(tr('That file is not a Catakana backup.'));
}

/** A real (keyboard-focusable) button that opens a hidden file picker. */
function importButton(app: App): HTMLElement {
  const input = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, onChange: (e: Event) => void importSave(app, e) });
  return h('span', null, h('button', { class: 'btn ghost', onClick: () => input.click() }, '📂 Import'), input);
}
