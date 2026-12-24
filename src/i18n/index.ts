/**
 * The language of menus and instructions. English is written in the code and doubles as the key; other languages are
 * dictionaries, loaded only when chosen. Text is translated where it reaches the page (src/ui/dom.ts), so screens
 * and games need nothing special. Whatever has no translation, such as word meanings, stays as it is.
 *
 * Keys may hold {} for anything, {#} for a number and {jp} for Japanese (no Latin letters); translations
 * place them by position: {0}, {1}… Keys that start with ! are so general that they would also match lesson content; only
 * explain() uses them.
 */
export type Language = 'en' | 'es';
export type Dictionary = Record<string, string>;

export const LANGUAGES: Record<Language, string> = { en: 'English', es: 'Español' };

const LOADERS: Record<Exclude<Language, 'en'>, () => Promise<{ default: Dictionary }>> = {
  es: () => import('./es'),
};

interface Pattern {
  re: RegExp;
  /** general enough to match lesson content by accident */
  loose: boolean;
  out: string;
}

let current: Language = 'en';
let exact: Map<string, string> | null = null;
let patterns: Pattern[] = [];
let cache = new Map<string, string>();

/** The best language we have for this device. */
export function deviceLanguage(wanted: readonly string[] = navigator.languages ?? []): Language {
  for (const w of wanted) {
    const code = w.slice(0, 2).toLowerCase();
    if (Object.hasOwn(LANGUAGES, code)) return code as Language;
  }
  return 'en';
}

export function language(): Language {
  return current;
}

const HOLE = /\{(?:#|jp)?\}/;

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function compile(entry: string, out: string): Pattern {
  const loose = entry.startsWith('!');
  const key = loose ? entry.slice(1) : entry;
  // what stands in quotes ends at the quote, and a general pattern covers one sentence
  const any = key.includes('“') ? '([^“”]*?)' : loose ? '((?:(?![.!?] \\S).)*?)' : '(.*?)';
  const re = key
    .split(/(\{(?:#|jp)?\})/)
    .map((p) => (p === '{}' ? any : p === '{#}' ? '([\\d,.]+)' : p === '{jp}' ? '([^A-Za-z]*?)' : escape(p)))
    .join('');
  return { re: new RegExp(`^${re}$`, 's'), loose, out };
}

export function useDictionary(lang: Language, dict: Dictionary | null): void {
  current = lang;
  cache = new Map();
  exact = dict && new Map(Object.entries(dict).filter(([k]) => !HOLE.test(k)));
  // the more words a pattern spells out, the surer the match
  const words = (k: string): number => k.replace(new RegExp(HOLE, 'g'), '').length;
  patterns = Object.entries(dict ?? {})
    .filter(([k]) => HOLE.test(k))
    .sort(([a], [b]) => words(b) - words(a))
    .map(([k, v]) => compile(k, v));
  if (typeof document !== 'undefined') document.documentElement.lang = lang;
}

/** Switch language. If its file can't be loaded, everything stays as it was. */
export async function setLanguage(lang: Language): Promise<boolean> {
  if (lang === current) return true;
  try {
    useDictionary(lang, lang === 'en' ? null : (await LOADERS[lang]()).default);
    return true;
  } catch {
    return false;
  }
}

function lookUp(text: string, loosely: boolean): string | null {
  const known = exact!.get(text);
  if (known !== undefined) return known;
  if (!/[A-Za-z]{2}/.test(text)) return null;
  for (const { re, loose, out } of patterns) {
    const m = loosely || !loose ? re.exec(text) : null;
    if (m) return out.replace(/\{(\d)\}/g, (_, i: string) => translate(m[Number(i) + 1] ?? '', loosely));
  }
  return null;
}

function translate(text: string, loosely: boolean): string {
  if (!exact) return text;
  const slot = loosely ? `!${text}` : text;
  const had = cache.get(slot);
  if (had !== undefined) return had;
  const core = text.trim();
  let out = core && lookUp(core, loosely);
  if (!out) {
    // explanations are put together from sentences: translate the ones we can
    const sentences = loosely ? core.split(/(?<=[.!?]) (?=\S)(?![^“”]*”)/) : [];
    out = sentences.length > 1 ? sentences.map((s) => translate(s, true)).join(' ') : core;
  }
  const done = text === core ? out : text.replace(core, () => out);
  if (cache.size > 2000) cache.clear();
  cache.set(slot, done);
  return done;
}

/** The text in the current language, or unchanged when there is no translation for it. */
export function tr(text: string): string {
  return translate(text, false);
}

/** For sentences the code puts together around Japanese, such as "ねこ means “cat”." */
export function explain(text: string): string {
  return translate(text, true);
}
