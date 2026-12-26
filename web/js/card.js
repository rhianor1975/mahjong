/**
 * Ultimate Mahjong — the hand-card panel.
 *
 * American mahjong is played against a published card of hand patterns, so the
 * player has to see it. This panel lists every pattern with a live "how close
 * am I?" reading computed from the visible hand, and marks the pattern the
 * player is currently closest to.
 */

import { cardFit } from '../../engine/ai.js';
import { el, clear } from './ui.js';

const DIFFICULTY_LABEL = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
const DIFFICULTY_ORDER = { easy: 0, medium: 1, hard: 2 };

export class CardPanel {
  constructor(root) {
    this.node = el('div', { class: 'card-panel hidden' });
    root.append(this.node);
    this.visible = false;
  }

  show(visible) {
    this.visible = visible;
    this.node.classList.toggle('hidden', !visible);
  }

  /** Hide the panel and empty it (leaving a card ruleset). */
  reset() {
    this.show(false);
    this.clear();
  }

  clear() {
    clear(this.node);
  }

  /**
   * @param {object} snap engine snapshot (uses the viewer's own hand)
   * @param {object} ruleset a ruleset exposing `handCard`
   */
  render(snap, ruleset) {
    clear(this.node);
    const card = ruleset?.handCard;
    if (!card?.length) return;

    const concealed = snap?.hand?.concealed ?? null;
    const jokers = snap?.hand?.jokers ?? 0;

    // fit each pattern against the visible hand
    const rows = card.map((pattern) => {
      const fit = concealed ? cardFit(concealed, jokers, [pattern]) : null;
      return {
        pattern,
        holes: fit ? fit.holes : null,
        filled: fit ? fit.filled : null,
      };
    });

    // closest first, then by value
    rows.sort((a, b) => (
      (a.holes ?? 99) - (b.holes ?? 99)
      || (b.pattern.points ?? 0) - (a.pattern.points ?? 0)
    ));
    const target = rows[0];

    this.node.append(
      el('h3', {}, el('span', { class: 'dot' }), 'Hand card'),
      el('div', { class: 'card-target' },
        el('span', { class: 'label', text: 'Target' }),
        el('b', { text: target?.pattern?.name ?? '—' }),
        el('span', {
          class: `fit${target?.holes === 0 ? ' done' : ''}`,
          text: target?.holes == null
            ? ''
            : target.holes === 0 ? 'complete!' : `${target.holes} short`,
        })),
    );

    const list = el('div', { class: 'card-list' });
    for (const row of rows) {
      const { pattern, holes } = row;
      const isTarget = pattern.id === target?.pattern?.id;
      const item = el('div', {
        class: `card-row${isTarget ? ' best' : ''}${holes === 0 ? ' done' : ''}`,
        title: pattern.description ?? '',
      },
        el('span', { class: 'pts', text: `${pattern.points}` }),
        el('span', { class: 'name', text: pattern.name }),
        el('span', { class: 'diff', text: DIFFICULTY_LABEL[pattern.difficulty] ?? pattern.difficulty ?? '' }),
        el('span', {
          class: 'fit',
          text: holes == null ? '' : holes === 0 ? '✓' : `-${holes}`,
        }),
      );
      list.append(item);
    }
    this.node.append(list);

    if (target?.pattern?.description) {
      this.node.append(el('div', { class: 'card-desc', text: target.pattern.description }));
    }
    if (ruleset.cardNotes) this.node.append(el('div', { class: 'card-notes', text: ruleset.cardNotes }));
  }
}

/** Difficulty buckets for the rules reference: [{ difficulty, patterns }]. */
export function cardByDifficulty(card) {
  const buckets = new Map();
  for (const pattern of card ?? []) {
    const key = pattern.difficulty ?? 'other';
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(pattern);
  }
  return [...buckets.entries()]
    .sort((a, b) => (DIFFICULTY_ORDER[a[0]] ?? 9) - (DIFFICULTY_ORDER[b[0]] ?? 9))
    .map(([difficulty, patterns]) => ({ difficulty, patterns }));
}
