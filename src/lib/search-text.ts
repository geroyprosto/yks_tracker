/** Fold Turkish spelling variants for lookup only. Keep display values and IDs intact. */
export function normalizeSearchText(value: string): string {
  return value.toLocaleLowerCase('tr-TR').normalize('NFD')
    .replace(/\p{M}/gu, '').replace(/ı/g, 'i').trim().replace(/\s+/gu, ' ');
}

export function searchTerms(query: string): string[] {
  const normalized = normalizeSearchText(query);
  return normalized ? normalized.split(' ') : [];
}

export function matchesSearchTerms(normalizedText: string, terms: readonly string[]): boolean {
  return terms.every(term => normalizedText.includes(term));
}
