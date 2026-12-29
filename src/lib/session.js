// One sitting: the time and words since the writer began or last finished.
// Survives a reload of the tab. Stepping away does not end it, but a long
// break does, so yesterday's writing never ends up in today's session.

const LONGEST_BREAK = 4 * 60 * 60 * 1000;
const EMPTY = { ms: 0, words: 0, lastInput: null };

export class Session {
  #storage;
  #key;

  constructor(storage, key) {
    this.#storage = storage;
    this.#key = key;
    Object.assign(this, EMPTY, JSON.parse(storage.getItem(key) ?? '{}'));
  }

  get started() {
    return this.lastInput !== null;
  }

  keystroke(now, words) {
    if (this.started && now - this.lastInput > LONGEST_BREAK) Object.assign(this, EMPTY);
    this.lastInput = now;
    this.words += words;
  }

  save() {
    this.#storage.setItem(this.#key, JSON.stringify({ ms: this.ms, words: this.words, lastInput: this.lastInput }));
  }

  // Ends the session and returns what was done in it.
  finish() {
    const { ms, words } = this;
    Object.assign(this, EMPTY);
    this.save();
    return { seconds: Math.floor(ms / 1000), words };
  }
}
