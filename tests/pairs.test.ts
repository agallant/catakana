import { describe, expect, it } from 'vitest';
import { textSize } from '../src/games/pairs';

describe('Neko Pairs card text', () => {
  it('keeps short text large and shrinks long words and phrases', () => {
    expect(textSize('あ')).toBe('');
    expect(textSize('shi')).toBe('');
    expect(textSize('🍖 meat')).toBe('long');
    expect(textSize('しんかんせん')).toBe('longer');
    expect(textSize('⛑️ samurai helmet')).toBe('longer');
    expect(textSize('🧊 refrigerator')).toBe('longer');
  });
});
