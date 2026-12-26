/**
 * Ultimate Mahjong — synthesised sound effects (WebAudio, no assets).
 * All effects are short and subtle; the whole thing is a no-op until the first
 * user gesture (browser autoplay policy).
 */

import { getSettings } from './settings.js';

let ctx = null;

function audio() {
  if (ctx) return ctx;
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return null;
  ctx = new Ctor();
  return ctx;
}

export function unlockAudio() {
  const a = audio();
  if (a && a.state === 'suspended') a.resume();
}

function tone({ freq = 440, dur = 0.08, type = 'sine', gain = 0.2, sweep = null, delay = 0 }) {
  const s = getSettings();
  if (!s.sound) return;
  const a = audio();
  if (!a) return;
  if (a.state === 'suspended') return; // not unlocked yet

  const now = a.currentTime + delay;
  const osc = a.createOscillator();
  const g = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (sweep) osc.frequency.exponentialRampToValueAtTime(sweep, now + dur);
  g.gain.setValueAtTime(0.0001, now);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain * s.volume), now + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
  osc.connect(g).connect(a.destination);
  osc.start(now);
  osc.stop(now + dur + 0.02);
}

function noise({ dur = 0.05, gain = 0.15, delay = 0, highpass = 900 }) {
  const s = getSettings();
  if (!s.sound) return;
  const a = audio();
  if (!a || a.state === 'suspended') return;
  const now = a.currentTime + delay;
  const frames = Math.floor(a.sampleRate * dur);
  const buffer = a.createBuffer(1, frames, a.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < frames; i++) {
    data[i] = (Math.random() * 2 - 1) * (1 - i / frames) ** 2;
  }
  const src = a.createBufferSource();
  src.buffer = buffer;
  const filter = a.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.value = highpass;
  const g = a.createGain();
  g.gain.value = gain * s.volume;
  src.connect(filter).connect(g).connect(a.destination);
  src.start(now);
}

export const sfx = {
  click: () => tone({ freq: 620, dur: 0.05, type: 'triangle', gain: 0.12 }),
  draw: () => noise({ dur: 0.045, gain: 0.1, highpass: 1400 }),
  discard: () => {
    noise({ dur: 0.07, gain: 0.16, highpass: 700 });
    tone({ freq: 180, dur: 0.07, type: 'square', gain: 0.06 });
  },
  claim: () => {
    tone({ freq: 300, dur: 0.09, type: 'square', gain: 0.14 });
    noise({ dur: 0.08, gain: 0.14, highpass: 400, delay: 0.02 });
  },
  riichi: () => {
    tone({ freq: 880, dur: 0.14, type: 'sine', gain: 0.16 });
    tone({ freq: 1320, dur: 0.16, type: 'sine', gain: 0.12, delay: 0.09 });
  },
  win: () => {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone({ freq: f, dur: 0.3, type: 'sine', gain: 0.18, delay: i * 0.09 }));
  },
  lose: () => {
    [392, 330, 262].forEach((f, i) => tone({ freq: f, dur: 0.28, type: 'triangle', gain: 0.12, delay: i * 0.11 }));
  },
  shuffle: () => noise({ dur: 0.35, gain: 0.07, highpass: 2200 }),
  tick: () => tone({ freq: 1200, dur: 0.03, type: 'sine', gain: 0.05 }),
};
