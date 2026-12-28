// Counting words in a text, and working out how many words one edit typed.

const SEPARATORS = /[\s\u2013\u2014]+/u;
const HAS_WORD_CHARACTER = /[\p{L}\p{N}]/u;
const IS_SEPARATOR = /[\s\u2013\u2014]/u;

export function countWords(text) {
  let count = 0;
  for (const piece of text.split(SEPARATORS)) {
    if (HAS_WORD_CHARACTER.test(piece)) count += 1;
  }
  return count;
}

// Finds the changed region, widened to whole words so that only a small slice
// of a long document is counted on each keystroke.
function changedSlices(before, after) {
  const shortest = Math.min(before.length, after.length);
  let start = 0;
  while (start < shortest && before[start] === after[start]) start += 1;
  let tail = 0;
  while (
    tail < shortest - start &&
    before[before.length - 1 - tail] === after[after.length - 1 - tail]
  ) {
    tail += 1;
  }

  let from = start;
  while (from > 0 && !IS_SEPARATOR.test(after[from - 1])) from -= 1;
  let to = after.length - tail;
  while (to < after.length && !IS_SEPARATOR.test(after[to])) to += 1;
  const suffix = after.slice(after.length - tail, to);
  const prefix = after.slice(from, start);

  return {
    before: prefix + before.slice(start, before.length - tail) + suffix,
    after: prefix + after.slice(start, after.length - tail) + suffix,
    // The text once the replaced part is gone but before the new part arrives.
    between: prefix + suffix,
  };
}

const TYPED = new Set(['insertText', 'insertLineBreak', 'insertParagraph']);
// Phone keyboards and autocorrect swap a whole word for a new version of it.
const REPLACED = new Set(['insertCompositionText', 'insertFromComposition', 'insertReplacementText']);

// Counts words as they are typed. Pasted, dropped and undone text is not
// typing, so it is ignored. Erasing a paragraph never lowers the count.
export class TypedWordCounter {
  // Set when a word that was already counted has just been erased, so fixing
  // a typo by retyping the word does not count it twice.
  #erasedWord = false;

  reset() {
    this.#erasedWord = false;
  }

  edit(before, after, inputType) {
    if (before === after) return 0;
    const slices = changedSlices(before, after);

    if (TYPED.has(inputType)) {
      return this.#credit(countWords(slices.after) - countWords(slices.between));
    }
    if (REPLACED.has(inputType)) {
      return this.#credit(countWords(slices.after) - countWords(slices.before));
    }
    if (inputType.startsWith('deleteContent') || inputType.startsWith('deleteWord')) {
      const removed = countWords(slices.before) - countWords(slices.after);
      if (removed > 0) this.#erasedWord = true;
      return 0;
    }
    this.reset();
    return 0;
  }

  #credit(change) {
    if (change < 0) {
      this.#erasedWord = true;
      return 0;
    }
    if (change > 0 && this.#erasedWord) {
      this.#erasedWord = false;
      return change - 1;
    }
    return change;
  }
}
