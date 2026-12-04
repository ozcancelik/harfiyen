// Where each speaker's own voice may be taken from, for a dub that reads them in it (OWN_VOICE): the longest
// stretches of the file where they speak on without a long pause or anyone else, cut to the reference length the
// model uses. The worker hears them and keeps the cleanest (a stretch under music or noise makes a noisy voice).

import type { Word } from "../engine";
import { MAX_REFERENCE } from "../tts/chatterbox";
import { speakerAt, type Speakers } from "./speakers";

/** Words further apart than this end a stretch: a pause, often someone else's turn or noise. */
const MAX_GAP = 1.2;
/** Stretches offered per speaker, the longest first. */
const CANDIDATES = 3;

export interface VoiceReference {
  /** -1: anyone's, for lines that carry no speaker. */
  speaker: number;
  start: number;
  end: number;
}

/**
 * Per speaker, the stretches of the file their voice may be taken from, the longest first; and some for anyone
 * (-1), the longest of all. `words`: the transcript, at the file's times.
 */
export function voiceReferences(words: Word[], speakers: Speakers | undefined): VoiceReference[] {
  const who = (w: Word) => (speakers?.turns.length ? speakerAt(speakers.turns, (w.start + w.end) / 2) : -1);
  const all: VoiceReference[] = [];
  const length = (r: VoiceReference) => r.end - r.start;
  let run: Word[] = [];
  let runner = -2;
  const close = () => {
    if (!run.length) return;
    const start = run[0].start;
    // As many whole words as fit in the reference.
    let end = run[0].end;
    for (const w of run) if (w.end - start <= MAX_REFERENCE) end = w.end;
    if (end > start) all.push({ speaker: runner, start: Math.max(0, start - 0.05), end: end + 0.1 });
    run = [];
  };
  for (const w of words) {
    if (!w.text.trim() || w.end <= w.start) continue;
    const s = who(w);
    const last = run.at(-1);
    if (last && (s !== runner || w.start - last.end > MAX_GAP)) close();
    runner = s;
    run.push(w);
  }
  close();
  all.sort((a, b) => length(b) - length(a));
  const refs: VoiceReference[] = [];
  for (const s of new Set(all.map((r) => r.speaker))) refs.push(...all.filter((r) => r.speaker === s).slice(0, CANDIDATES));
  if (!refs.some((r) => r.speaker === -1)) refs.push(...all.slice(0, CANDIDATES).map((r) => ({ ...r, speaker: -1 })));
  // A short stretch still serves: a poor likeness beats a stranger's voice.
  return refs;
}

/**
 * How good a reference `x` makes: how far its speech stands above the noise between the words (dB), and its
 * length, up to the few seconds that make a likeness. Music or a noisy room under the speech is copied into the
 * voice; a stretch of a second or two catches too little of it.
 */
export function referenceScore(x: Float32Array, rate: number): number {
  const size = Math.round(0.02 * rate);
  const levels: number[] = [];
  for (let i = 0; i + size <= x.length; i += size) {
    let e = 0;
    for (let j = i; j < i + size; j++) e += x[j] * x[j];
    levels.push(Math.sqrt(e / size));
  }
  if (levels.length < 10) return -Infinity;
  levels.sort((a, b) => a - b);
  const noise = levels[Math.floor(levels.length * 0.1)] + 1e-5;
  const speech = levels[Math.floor(levels.length * 0.9)];
  return 20 * Math.log10(speech / noise) + 3 * Math.min(x.length / rate, 6);
}
