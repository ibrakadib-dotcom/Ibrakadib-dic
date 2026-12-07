import { describe, expect, it } from 'vitest';
import { foldLatin, latinSortKey } from '@shared/lang/latin/collate';

const order = (words: string[], backwardAccents = false) =>
  [...words].sort((a, b) => {
    const ka = latinSortKey(a, { backwardAccents });
    const kb = latinSortKey(b, { backwardAccents });
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });

describe('French collation', () => {
  it('uses traditional backward accents: cote < côte < coté < côté', () => {
    expect(order(['côté', 'coté', 'côte', 'cote'], true)).toEqual(['cote', 'côte', 'coté', 'côté']);
  });
  it('uses forward accents when backward accents are off', () => {
    expect(order(['côté', 'coté', 'côte', 'cote'], false)).toEqual(['cote', 'coté', 'côte', 'côté']);
  });
  it('ignores accents at the primary level', () => {
    expect(order(['étude', 'été', 'être', 'etc.'], true)).toEqual(['etc.', 'été', 'être', 'étude']);
  });
  it('expands ligatures: œuf is filed as oeuf', () => {
    expect(order(['offre', 'œuf', 'odeur'], true)).toEqual(['odeur', 'œuf', 'offre']);
  });
  it('sorts ç as c', () => {
    expect(order(['cuir', 'ça', 'cabane'], true)).toEqual(['ça', 'cabane', 'cuir']);
  });
  it('ignores hyphens and apostrophes', () => {
    expect(order(['porte-monnaie', 'portefeuille', 'porter'], true)).toEqual(['portefeuille', 'porte-monnaie', 'porter']);
  });
  it('puts lowercase before uppercase on ties', () => {
    expect(order(['Paris', 'paris'])).toEqual(['paris', 'Paris']);
  });
});

describe('English collation', () => {
  it('is case-insensitive at the primary level', () => {
    expect(order(['banana', 'Apple', 'cherry', 'apricot'])).toEqual(['Apple', 'apricot', 'banana', 'cherry']);
  });
  it('sorts word by word', () => {
    expect(order(['newt', 'new york', 'newspaper'])).toEqual(['new york', 'newspaper', 'newt']);
  });
  it('folds accents for search', () => {
    expect(foldLatin('Crème Brûlée')).toBe('creme brulee');
    expect(foldLatin('Œuvre')).toBe('oeuvre');
  });
});
