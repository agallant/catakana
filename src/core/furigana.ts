/** Strip {kanji|kana} markup down to kana for speech. */
export function readingOf(markup: string): string {
  return markup.replace(/\{([^|}]+)\|([^}]+)\}/g, '$2');
}
