// Measures writing time. The clock starts on a keystroke, stops the moment the
// writer leaves the page, and pauses when nothing has been typed for a while.

// A longer gap between ticks means the computer slept or the page was frozen.
const LONGEST_TICK = 5000;

export class FocusClock {
  state = 'ready'; // ready | writing | paused | away
  stretch = 0; // ms written since the writer last left the page
  #lastTick = null;
  #lastInput = null;

  constructor({ idleLimit }) {
    this.idleLimit = idleLimit; // ms; 0 never pauses
  }

  // Returns the milliseconds of writing time earned since the last call.
  tick(now, onPage) {
    const elapsed = this.#lastTick === null ? 0 : now - this.#lastTick;
    let earned = 0;

    if (this.state === 'writing' && elapsed > 0) {
      if (elapsed > LONGEST_TICK) {
        this.state = 'away';
        this.stretch = 0;
      } else {
        const pauseAt = this.idleLimit > 0 ? this.#lastInput + this.idleLimit : Infinity;
        earned = Math.max(0, Math.min(now, pauseAt) - this.#lastTick);
        this.stretch += earned;
        if (now >= pauseAt) this.state = 'paused';
      }
    }

    if (!onPage && this.state !== 'ready') {
      this.state = 'away';
    }
    this.#lastTick = now;
    return earned;
  }

  keystroke(now) {
    const earned = this.tick(now, true);
    if (this.state === 'away' || this.state === 'ready') this.stretch = 0;
    this.state = 'writing';
    this.#lastInput = now;
    return earned;
  }

  // Stops until the next keystroke. Call tick() first to collect the last moments.
  finish() {
    this.state = 'ready';
    this.stretch = 0;
  }

  startNewDay() {
    this.stretch = 0;
  }
}
