import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import es from '../src/i18n/es';
import { deviceLanguage, explain, language, setLanguage, tr, useDictionary } from '../src/i18n';
import { adjectiveWhy, counterWhy, dateWhy, durationWhy, timeWhy, verbWhy } from '../src/core/explain';
import { FORM_LABEL, isVerbEntry, type Form } from '../src/core/conjugate';
import { ADJECTIVES, ADJ_FORM_LABEL, type AdjForm } from '../src/core/adjectives';
import { COUNTERS } from '../src/data/counters';
import { DURATION_MAX, DURATION_UNITS } from '../src/data/time';
import { ALL_WORDS } from '../src/data/vocab';
import { HATS } from '../src/core/cats';
import { SKILLS } from '../src/ui/gamelist';
import { h, fill } from '../src/ui/dom';

afterEach(() => useDictionary('en', null));

/** Every piece of text in a source file: literals, and templates with their holes as {}. */
function strings(file: string): string[] {
  const out = new Set<string>();
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const visit = (n: ts.Node): void => {
    if (ts.isImportDeclaration(n) || ts.isTypeNode(n)) return;
    // class names, link targets, ids and the like are not shown to anyone
    if (ts.isPropertyAssignment(n) && NOT_TEXT.has(n.name.getText(source).replace(/'/g, ''))) return;
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) out.add(n.text);
    else if (ts.isTemplateExpression(n)) out.add(n.head.text + n.templateSpans.map((s) => `{}${s.literal.text}`).join(''));
    ts.forEachChild(n, visit);
  };
  visit(source);
  return [...out];
}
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
  const shape = (key: string): string => key.replace(/^!/, '').replace(/\{(?:#|jp)?\}/g, '{}');
  const known = new Set(Object.keys(es).map(shape));

  it('has every piece of interface text', () => {
    const missing = INTERFACE.flatMap((file) =>
      strings(file)
        .filter((s) => /[A-Za-z]{2}/.test(s.replaceAll('{}', '')) && (/[A-Z]/.test(s) || /[a-z] [a-z]/.test(s)))
        .filter((s) => !SAME.some((re) => re.test(s)) && !/^[a-zA-Z]+([-/][\w{}]*)+$/.test(s) && !/^[a-z]+([A-Z][a-z]+)+$/.test(s) && !/^[a-z -]+$/.test(s))
        // a hole may hold a number, Japanese or a word
        .filter((s) => !known.has(s.trim()) && !['7', 'ねこ', ''].some((x) => explain(s.replaceAll('{}', x)) !== s.replaceAll('{}', x)))
        .map((s) => `${file}: ${s}`),
    );
    expect(missing).toEqual([]);
  });

  it('names the skills and the wardrobe', () => {
    for (const s of [...SKILLS.map((x) => x.id).filter((id) => id !== 'all'), ...HATS.map((x) => x.name)]) expect(s in es, s).toBe(true);
  });

  it('puts every hole of the English text somewhere it exists', () => {
    for (const [key, out] of Object.entries(es)) {
      const holes = (key.match(/\{(?:#|jp)?\}/g) ?? []).length;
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
});
