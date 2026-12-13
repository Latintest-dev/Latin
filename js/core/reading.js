// Graded reading: stories in chapters (content/reading/*.json), each with comprehension questions, a writing task and a
// speaking task. Pure functions (no DOM, no storage); the Read screen draws them.
//
// Progress lives beside the sentence records, under ids of its own, so export and import merge it like everything else
// and none of it is ever scheduled as a review:
//   read.<chapter id>    { best, of, said, upd }   questions answered right (best run) and how the retelling went
//   write.<chapter id>   { text, upd }             your own composition
//   look.<word id>       { upd }                   a word you tapped for help; it comes up first as a word card

import { parseWord, normStrict, featureLabel } from '../engine/latin.js';

export const readKey = (chapterId) => `read.${chapterId}`;
export const writeKey = (chapterId) => `write.${chapterId}`;
export const lookKey = (lexId) => `look.${lexId}`;

/** A line cut into words and the punctuation between them: [{ t, word }]. */
export function splitLine(la) {
  return String(la).split(/(\p{L}+)/u).filter(Boolean).map((t) => ({ t, word: /^\p{L}/u.test(t) }));
}

/**
 * What a word in a text can be, most likely first: [{ lexId, lemma, gloss, labels: [..] }].
 * A reading that matches the long vowels as written beats one that only matches without them (māne is not manē).
 */
export function lookup(content, word) {
  let parses = parseWord(content.index, word);
  const written = normStrict(parses[0]?.enc ? word.slice(0, -2) : word);
  const exact = parses.filter((p) => normStrict(p.form) === written);
  if (exact.length) parses = exact;
  const byWord = new Map();
  for (const p of parses) {
    if (!byWord.has(p.lexId)) byWord.set(p.lexId, { lexId: p.lexId, lemma: p.lemma, gloss: p.gloss, enc: p.enc, keys: [] });
    byWord.get(p.lexId).keys.push(p.key);
  }
  const rank = (w) => (content.index.lex.get(w.lexId)?.vocabOnly ? 1e7 : 0) + (content.wordRank.get(w.lexId) ?? 1e6);
  return [...byWord.values()].sort((a, b) => rank(a) - rank(b)).map(({ keys, ...w }) => ({
    ...w, labels: [...new Set(keys.filter((k) => k !== 'indecl' && k !== 'lemma').map(featureLabel))],
  }));
}

export const isName = (lemma) => lemma !== lemma.toLowerCase();

/** Share of the running words of a chapter you have already studied (names count as known). */
export function coverage(content, chapter, studied) {
  let total = 0; let known = 0;
  for (const [la] of chapter.lines) {
    for (const { t, word } of splitLine(la)) {
      if (!word) continue;
      total++;
      const all = lookup(content, t);
      if (all.some((w) => studied.has(w.lexId) || isName(w.lemma))) known++;
    }
  }
  return { known, total, share: total ? known / total : 0 };
}

export const allChapters = (content) => (content.stories || []).flatMap((story) => story.chapters.map((chapter, n) => ({ story, chapter, n })));

export const findChapter = (content, id) => allChapters(content).find((c) => c.chapter.id === id) ?? null;

export const isDone = (items, chapterId) => !!items[readKey(chapterId)]?.of;

/** The first chapter whose questions you have not finished. */
export const nextChapter = (content, items) => allChapters(content).find((c) => !isDone(items, c.chapter.id)) ?? null;

/** Words in a draft that the app's dictionary does not know (a likely misspelling; grammar is NOT checked). */
export function unknownWords(index, text) {
  const found = String(text).match(/\p{L}+/gu) || [];
  return [...new Set(found.filter((w) => !parseWord(index, w).length))];
}

/** Everything you have written, with the task it answered, ready to paste into a chat for correction. */
export function writingForCorrection(content, items) {
  const parts = [];
  for (const { story, chapter, n } of allChapters(content)) {
    const rec = items[writeKey(chapter.id)];
    if (rec?.text?.trim()) parts.push(`${story.title}, chapter ${n + 1} (${chapter.title})\nTask: ${chapter.compose.prompt}\nMy Latin:\n${rec.text.trim()}`);
  }
  if (!parts.length) return '';
  return `Please correct my Latin. For each mistake, show the fix and explain it briefly, and tell me where a Roman would phrase it differently.\n\n${parts.join('\n\n')}\n`;
}
