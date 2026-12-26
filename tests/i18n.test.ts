import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import es from '../src/i18n/es';
import { deviceLanguage, explain, language, setLanguage, tr, useDictionary } from '../src/i18n';
import { adjectiveWhy, counterWhy, dateWhy, durationWhy, spellingWhy, timeWhy, verbWhy } from '../src/core/explain';
import { FORM_LABEL, isVerbEntry, type Form } from '../src/core/conjugate';
import { ADJECTIVES, ADJ_FORM_LABEL, type AdjForm } from '../src/core/adjectives';
import { COUNTERS } from '../src/data/counters';
import { DURATION_MAX, DURATION_UNITS } from '../src/data/time';
import { ALL_WORDS } from '../src/data/vocab';
import { HATS } from '../src/core/cats';
import { SKILLS } from '../src/ui/gamelist';
import { h, fill, raw } from '../src/ui/dom';
import { App } from '../src/ui/app';
import { SCENES } from '../src/data/roleplay';
import { PARTICLES } from '../src/data/particles';
import type { Item } from '../src/games/types';
import { settingsScreen } from '../src/screens/settings';

afterEach(() => useDictionary('en', null));

/**
 * Every piece of text in a source file: literals, and templates with their holes as {}. Text handed to explain() is
 * looked up sentence by sentence, everything else as a whole.
 */
function texts(file: string): { text: string; explained: boolean }[] {
  const out = new Map<string, boolean>();
  const put = (text: string, n: ts.Node): void => {
    let explained = file.endsWith('core/explain.ts');
    for (let up = n.parent; up && !explained; up = up.parent) explained = ts.isCallExpression(up) && up.expression.getText(source) === 'explain';
    // once shown as a whole is enough to need a translation as a whole
    out.set(text, explained && out.get(text) !== false);
  };
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const visit = (n: ts.Node): void => {
    if (ts.isImportDeclaration(n) || ts.isTypeNode(n)) return;
    // class names, link targets, ids and the like are not shown to anyone
    if (ts.isPropertyAssignment(n) && NOT_TEXT.has(n.name.getText(source).replace(/'/g, ''))) return;
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) put(n.text, n);
    else if (ts.isTemplateExpression(n)) put(n.head.text + n.templateSpans.map((s) => `{}${s.literal.text}`).join(''), n);
    ts.forEachChild(n, visit);
  };
  visit(source);
  return [...out].map(([text, explained]) => ({ text, explained }));
}
const strings = (file: string): string[] => texts(file).map((x) => x.text);
const NOT_TEXT = new Set(['class', 'id', 'for', 'type', 'href', 'target', 'rel', 'src', 'viewBox', 'd', 'fill', 'stroke', 'role', 'style', 'transform', 'inputmode', 'autocomplete']);

const files = (dir: string): string[] => readdirSync(dir).filter((f) => f.endsWith('.ts')).map((f) => join(dir, f));
const INTERFACE = [
  ...['src/ui', 'src/screens', 'src/games'].flatMap(files),
  ...['adjectives', 'conjugate', 'explain', 'kid', 'progress', 'readiness', 'review'].map((f) => `src/core/${f}.ts`),
];
/** Text that is meant to stay as it is in every language. */
const SAME = [
  /^(kun|on): $/, // the usual names for kanji readings
  /^(Mochi|Tama|Sora|Kuro|Momo|Nori|Chibi|Miso)$/, // cat names
  /^(CC BY 3\.0|Build \{\} · \{\})$/,
  /^\(prefers-/, /^#\//, /^[a-zA-Z]+\([\d{} .-]+\)$/, // media queries, routes, SVG transforms
  /^(himeji|hikone|matsue|matsumoto|inuyama|yoshino|kumano):/, // photo ids
  /^catakana-/, // file names
  /^to $/, // stripped from verb meanings
  /^Cat$/, // the logo
  /^( means \{\}|\{\} is read \{\}|It is \{\})$/, // parts of a sentence that is translated as a whole
  /^free \(not busy\)$/, // a word's meaning
];

describe('Spanish', () => {
  beforeEach(() => useDictionary('es', es));
  const shape = (key: string): string => key.replace(/^!/, '').replace(/\{(?:#|jp|=)?\}/g, '{}');
  const known = new Set(Object.keys(es).map(shape));

  /** Whether the text comes out in Spanish, looked up the way the app does it. A hole may hold a number, Japanese or a word. */
  const covered = (text: string, explained: boolean): boolean => {
    const key = text.trim().replace(/(\{\})+/g, '{}');
    if (known.has(key)) return !loose.has(key) || explained;
    return ['7', 'ねこ', 'inu', ''].some((x) => {
      const full = text.replaceAll('{}', x);
      const parts = explained ? full.trim().split(/(?<=[.!?]) (?=\S)(?![^“”]*”)/).filter((s) => /[A-Za-z]{2}/.test(s.replaceAll(x, ''))) : [full];
      // every sentence, or part of it would stay in English
      return parts.every((s) => (explained ? explain(s) : tr(s)) !== s);
    });
  };
  const loose = new Set(Object.keys(es).filter((k) => k.startsWith('!') && !(k.slice(1) in es)).map(shape));

  it('has every piece of interface text', () => {
    const missing = INTERFACE.flatMap((file) =>
      texts(file)
        .filter(({ text: s }) => /[A-Za-z]{2}/.test(s.replaceAll('{}', '')) && (/[A-Z]/.test(s) || /[a-z] [a-z]/.test(s)))
        .filter(({ text: s }) => !SAME.some((re) => re.test(s)) && !/^[a-zA-Z]+([-/][\w{}]*)+$/.test(s) && !/^[a-z]+([A-Z][a-z]+)+$/.test(s) && !/^[a-z -]+$/.test(s))
        .filter(({ text, explained }) => !covered(text, explained))
        .map(({ text }) => `${file}: ${text}`),
    );
    expect(missing).toEqual([]);
  });

  it('notices a sentence that is only partly translated, and one that is not looked up loosely', () => {
    expect(covered('It is {}. Something nobody translated.', true)).toBe(false);
    expect(covered('It is {}. You wrote {}.', true)).toBe(true);
    expect(covered('It is {}. You wrote {}.', false)).toBe(false);
    expect(covered('It is {}.', false)).toBe(false);
  });

  it('gives the reason behind every role-play reply and particle', () => {
    const whys = [...SCENES.flatMap((s) => s.turns.flatMap((t) => t.replies.map((r) => r.why))), ...PARTICLES.map((p) => p.why)];
    expect(whys.filter((w) => tr(w) === w)).toEqual([]);
  });

  it('puts lesson text on the page with raw(), so it is never taken for a label', () => {
    const LESSON = new Set(['en', 'meaning', 'options', 'choices', 'clue', 'facts', 'q']);
    const found = ['src/ui', 'src/screens', 'src/games'].flatMap(files).flatMap((file) => {
      const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
      const out: string[] = [];
      const visit = (n: ts.Node, shown: boolean): void => {
        if (ts.isCallExpression(n)) {
          const name = n.expression.getText(source);
          if (['h', 's', 'fill', 'say'].includes(name)) shown = true;
          else if (shown && name === 'meaning') out.push(n.getText(source));
          // text that is safe, or not shown by this call
          else if (['raw', 'ruby', 'explain'].includes(name)) return;
        }
        // what a list is turned into is checked on its own; attributes can't be raw
        if (ts.isFunctionLike(n) || ts.isObjectLiteralExpression(n)) shown = false;
        if (ts.isConditionalExpression(n)) {
          // what is only asked about is not shown
          visit(n.whenTrue, shown);
          visit(n.whenFalse, shown);
          return;
        }
        if (shown && ts.isPropertyAccessExpression(n) && LESSON.has(n.name.text) && !ts.isPropertyAccessExpression(n.parent)) out.push(n.getText(source));
        ts.forEachChild(n, (c) => visit(c, shown));
      };
      visit(source, false);
      return out.map((x) => `${file}: ${x}`);
    });
    expect(found).toEqual([]);
  });

  it('keeps names, meanings and what the player wrote as they are', () => {
    expect(tr('Summer · Lv 3')).toBe('Summer · Nv 3');
    expect(tr('Summer is asleep')).toBe('Summer está durmiendo');
    expect(tr('Erase Home’s progress? Other players on this device are not affected.')).toContain('Home');
    expect(explain('民 means “people”.')).toBe('民 significa «people».');
    expect(explain('あした means “tomorrow”. You picked 民 (たみ), “people”.')).toBe('あした significa «tomorrow». Elegiste 民 (たみ), «people».');
    const inu: Item = { id: 'inu', kind: 'word', text: 'いぬ', reading: 'いぬ', romaji: 'inu', en: 'dog' };
    expect(spellingWhy(inu, 'ine')).toBe('Es いぬ, inu (“dog”). Escribiste ine.');
    expect(spellingWhy(inu, 'いね')).toBe('Es いぬ, inu (“dog”). Escribiste いね.');
    // counting things does need the noun
    expect(explain('How many books?')).toBe('¿Cuántos hay? (libros)');
    expect(h('p', null, raw('tomorrow')).textContent).toBe('tomorrow');
  });

  it('names the skills and the wardrobe', () => {
    for (const s of [...SKILLS.map((x) => x.id).filter((id) => id !== 'all'), ...HATS.map((x) => x.name)]) expect(s in es, s).toBe(true);
  });

  it('puts every hole of the English text somewhere it exists', () => {
    for (const [key, out] of Object.entries(es)) {
      const holes = (key.match(/\{(?:#|jp|=)?\}/g) ?? []).length;
      for (const m of out.matchAll(/\{(\d)\}/g)) expect(Number(m[1]), key).toBeLessThan(holes);
      expect(out.trim(), key).not.toBe('');
    }
  });

  it('leaves lesson content alone: meanings, stories and notes are never half translated', () => {
    const touched = files('src/data')
      .flatMap(strings)
      .filter((s) => / /.test(s) && /[A-Za-z]{2}/.test(s) && !(s in es) && tr(s) !== s);
    expect(touched).toEqual([]);
  });

  it('fills in names and numbers', () => {
    expect(tr('Mochi is asleep')).toBe('Mochi está durmiendo');
    expect(tr('12 of 40 solid · 3 learning')).toBe('12 de 40 afianzados · 3 en curso');
    expect(tr('🍗 Seasonal treat at the market · until Dec 25')).toBe('🍗 Dulce de temporada en el mercado · hasta el 25 dic');
    expect(tr(' ready ')).toBe(' ready ');
    expect(tr(' Quit ')).toBe(' Salir ');
  });

  it('translates an explanation sentence by sentence', () => {
    expect(explain('いぬ means “dog”. You picked ねこ, “cat”.')).toBe('いぬ significa «dog». Elegiste ねこ, «cat».');
    expect(explain('はい means “Yes! It is.”. You picked いぬ, “dog”.')).toBe('はい significa «Yes! It is.». Elegiste いぬ, «dog».');
    expect(explain('匹 counts small animals. 3匹 is さんびき, not さんひき.')).toBe('匹 cuenta animales pequeños. 3匹 es さんびき, no さんひき.');
  });

  it('has no English left in any worked-out explanation', () => {
    const verbs = ALL_WORDS.filter((w) => isVerbEntry(w.reading, w.en)).map((w) => w.reading);
    const all = [
      ...verbs.flatMap((v) => (Object.keys(FORM_LABEL) as Form[]).map((f) => verbWhy(v, f))),
      ...ADJECTIVES.flatMap((a) => (Object.keys(ADJ_FORM_LABEL) as AdjForm[]).map((f) => adjectiveWhy(a, f))),
      ...COUNTERS.flatMap((c) => c.readings.map((_, i) => counterWhy(c, i + 1))),
      ...Array.from({ length: 12 * 60 }, (_, i) => timeWhy(1 + Math.floor(i / 60), i % 60)),
      ...Array.from({ length: 12 * 31 }, (_, i) => dateWhy(1 + Math.floor(i / 31), 1 + (i % 31))),
      ...DURATION_UNITS.flatMap((u) => Array.from({ length: DURATION_MAX[u] }, (_, i) => durationWhy(u, i + 1))),
    ];
    expect(all.length).toBeGreaterThan(1500);
    expect(all.filter((s) => /\b(is|not|the|and|counts|has|add|drop|After|minutes?|things?)\b/.test(s))).toEqual([]);
  });

  it('reaches everything put on the page, including labels', () => {
    const el = h('div', null, h('button', { 'aria-label': 'Quit', class: 'Settings' }, 'Settings'));
    expect(el.innerHTML).toBe('<button aria-label="Salir" class="Settings">Ajustes</button>');
    fill(el, 'Not now');
    expect(el.textContent).toBe('Ahora no');
  });
});

describe('choosing a language', () => {
  it('follows the device, else English', () => {
    expect(deviceLanguage(['es-MX', 'en-US'])).toBe('es');
    expect(deviceLanguage(['fr-FR', 'es'])).toBe('es');
    expect(deviceLanguage(['fr-FR'])).toBe('en');
    expect(deviceLanguage([])).toBe('en');
  });
  it('switches there and back', async () => {
    expect(await setLanguage('es')).toBe(true);
    expect([language(), document.documentElement.lang, tr('Quit')]).toEqual(['es', 'es', 'Salir']);
    await setLanguage('en');
    expect([document.documentElement.lang, tr('Quit')]).toEqual(['en', 'Quit']);
  });
  it('keeps the latest choice when an earlier one is still loading', async () => {
    const first = setLanguage('es');
    expect(await setLanguage('en')).toBe(true);
    expect(await first).toBe(null);
    expect([language(), tr('Quit')]).toEqual(['en', 'Quit']);
  });
  it('loads once when the same language is asked for twice', async () => {
    expect(await Promise.all([setLanguage('es'), setLanguage('es')])).toEqual([true, true]);
    expect(language()).toBe('es');
  });
  it('is not carried over to a player who takes over meanwhile', async () => {
    localStorage.clear();
    const app = new App(document.createElement('div'));
    app.store.update((s) => { s.settings.language = 'en'; });
    const first = app.store.playerId;
    app.render = () => {};
    app.store.addPlayer();
    expect(app.store.playerId).not.toBe(first);
    app.store.update((s) => { s.settings.language = 'en'; });
    await app.ready;
    const el = settingsScreen(app).el;
    el.querySelector<HTMLButtonElement>('button[lang=es]')!.click();
    app.store.switchPlayer(first);
    await new Promise((r) => setTimeout(r, 50));
    expect([app.store.data.settings.language, language()]).toEqual(['en', 'en']);
    // and the same player can still choose it
    settingsScreen(app).el.querySelector<HTMLButtonElement>('button[lang=es]')!.click();
    await new Promise((r) => setTimeout(r, 50));
    expect([app.store.data.settings.language, language()]).toEqual(['es', 'es']);
  });
});
