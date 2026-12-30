const words = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [];

// Lexical selection, not semantic search. Preserve source order and a fixed budget.
export function selectContext(text, question) {
  if (text.length <= 5000) return text;
  const terms = new Set(words(question));
  const candidates = [];
  for (let start = 0; start < text.length; start += 1000) {
    const passage = text.slice(start, start + 1200);
    const vocabulary = new Set(words(passage));
    const score = [...terms].filter(term => vocabulary.has(term)).length;
    if (score) candidates.push({ start, passage, score });
  }
  if (!candidates.length) return text.slice(0, 5000);
  return candidates.sort((a, b) => b.score - a.score || a.start - b.start)
    .slice(0, 4).sort((a, b) => a.start - b.start)
    .map(item => item.passage).join('\n[...]\n').slice(0, 5000);
}
