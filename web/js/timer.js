/**
 * Ultimate Mahjong — the per-turn countdown and the hand clock.
 *
 * The countdown is a pacing aid for local play: when it runs out the app plays
 * the coach's recommended discard (or passes on a claim) so a slow decision
 * never stalls the table. The hand clock just shows how long the current hand
 * has been going.
 */

import { el } from './ui.js';

/**
 * setInterval that does not hold a Node process open.
 * In the browser the returned handle is a number and this is a no-op; under
 * `node --test` the handle is a Timeout and unref() lets the test run finish.
 */
function interval(fn, ms) {
  const handle = setInterval(fn, ms);
  if (handle && typeof handle.unref === 'function') handle.unref();
  return handle;
}

export class TurnTimer {
  constructor(root) {
    this.node = el('div', { class: 'turn-timer-pill hidden' });
    this.secs = el('span', { class: 'secs', text: '' });
    this.bar = el('div', { class: 'bar' });
    this.node.append(el('span', { class: 'icon', text: '⏱' }), this.secs, this.bar);
    root.append(this.node);

    this.interval = null;
    this.deadline = 0;
    this.total = 0;
    this.onExpire = null;
    this.key = null;
  }

  get running() {
    return this.interval !== null;
  }

  /**
   * Start (or keep) a countdown.
   * @param {string} key identifies the decision; the timer restarts only when it changes
   * @param {number} seconds
   * @param {Function} onExpire called once when the time runs out
   */
  start(key, seconds, onExpire) {
    if (this.key === key && this.running) return; // same decision, keep counting
    this.stop();
    this.key = key;
    this.total = Math.max(1, seconds) * 1000;
    this.deadline = Date.now() + this.total;
    this.onExpire = onExpire;
    this.node.classList.remove('hidden');
    this.node.classList.remove('urgent');
    this.interval = interval(() => this.tick(), 100);
    this.tick();
  }

  tick() {
    const left = this.deadline - Date.now();
    if (left <= 0) {
      const cb = this.onExpire;
      this.stop();
      if (cb) cb();
      return;
    }
    this.secs.textContent = `${Math.ceil(left / 1000)}s`;
    this.bar.style.width = `${Math.max(0, (left / this.total) * 100)}%`;
    this.node.classList.toggle('urgent', left < 3000);
  }

  stop() {
    if (this.interval !== null) {
      clearInterval(this.interval);
      this.interval = null;
    }
    this.deadline = 0;
    this.key = null;
    if (this.node) this.node.classList.add('hidden');
  }
}

/** Elapsed time display for the hand in progress. */
export class HandClock {
  constructor(root) {
    this.node = el('div', { class: 'hand-clock hidden', text: '0:00' });
    root.append(this.node);
    this.startedAt = 0;
    this.interval = null;
  }

  start() {
    this.startedAt = Date.now();
    this.node.classList.remove('hidden');
    if (this.interval === null) {
      this.interval = interval(() => this.tick(), 500);
    }
    this.tick();
  }

  tick() {
    if (!this.startedAt) return;
    const elapsed = Math.max(0, Date.now() - this.startedAt);
    const total = Math.floor(elapsed / 1000);
    const mins = Math.floor(total / 60);
    const secs = String(total % 60).padStart(2, '0');
    this.node.textContent = `${mins}:${secs}`;
  }

  stop() {
    if (this.interval !== null) {
      clearInterval(this.interval);
      this.interval = null;
    }
    this.startedAt = 0;
    this.node.classList.add('hidden');
  }
}
