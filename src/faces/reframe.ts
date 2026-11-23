// A crop that follows the faces ("Kadraj konuşanı takip etsin"): the slice of a landscape picture kept for a
// vertical video moves to whoever is speaking. Which face is whose voice comes from how much each mouth moves
// during each speaker's turns (mouth.ts), unless the user said. With no speakers told apart, each moment of speech
// goes to the face whose mouth moves most around it, each mouth measured against its own usual (a face near the
// camera moves more in any case); with no transcript either, the largest face is followed. A change of speaker is a cut, as an editor would make it; while one person speaks the crop stays put
// until their face drifts off the middle, then eases after it. Speakers who talk for only a moment get no cut.

import type { Crop, Placement } from "../lib/crop";
import type { Speakers } from "../lib/speakers";
import type { Word } from "../engine";
import { boxAt, type Box, type Faces } from ".";

/** Where the crop is at `t`: its top left corner as fractions of the picture; `cut`: it jumps here. */
export interface FrameKey {
  t: number;
  x: number;
  y: number;
  cut?: boolean;
}

/** The crop over time: its size (fractions of the picture) and where it is. */
export interface Follow {
  w: number;
  h: number;
  keys: FrameKey[];
}

/** A shot shorter than this is not cut to; the crop stays on whoever was before, seconds. */
const MIN_SHOT = 1.5;
/** The face may wander this far from the middle, as a share of the crop, before the crop moves after it. */
const DEAD = 0.12;
/** How much of the way the crop moves towards the face per look once it does. */
const EASE = 0.3;
/** Where the face sits in the crop, from its top (a little above the middle, as a portrait is framed). */
const EYE_LINE = 0.42;
/** Target positions are averaged over this much time either side, seconds. */
const STEADY = 0.4;

/** The crop can follow: a slice of a fixed shape, not all of the picture. */
export const canFollow = (c: Crop | null): c is Crop => !!c && c.fit === "fill" && c.aspect !== "free" && (c.w < 0.999 || c.h < 0.999);

/** The turn's speaker at `t`, or -1 between turns. A turn ends just before its end, so the next one starts on time. */
function speakingAt(sp: Speakers, t: number): number {
  const turns = sp.turns;
  let lo = 0;
  let hi = turns.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (turns[mid].end <= t) lo = mid + 1;
    else if (turns[mid].start > t) hi = mid - 1;
    else return turns[mid].speaker;
  }
  return -1;
}

/**
 * Which face each speaker is: their face's number, or -1 when none is. The user's choices (FaceTrack.speaker) come
 * first; the rest are guessed, one face per speaker, from how much more each mouth moves in a speaker's turns than
 * in the others'. `guessed` says which were guessed.
 */
export function matchSpeakers(faces: Faces, sp: Speakers): { face: number[]; guessed: boolean[] } {
  const n = sp.names.length;
  const face = new Array<number>(n).fill(-1);
  const guessed = new Array<boolean>(n).fill(false);
  const taken = new Set<number>();
  faces.tracks.forEach((tr, f) => {
    if (tr.speaker === undefined) return;
    taken.add(f);
    if (tr.speaker >= 0 && tr.speaker < n && face[tr.speaker] < 0) face[tr.speaker] = f;
  });
  // How much each face's mouth moves, in each speaker's turns and outside them.
  const scores: { f: number; s: number; score: number }[] = [];
  faces.tracks.forEach((tr, f) => {
    if (taken.has(f)) return;
    const sum = new Array<number>(n).fill(0);
    const count = new Array<number>(n).fill(0);
    let all = 0;
    let allN = 0;
    for (const b of tr.boxes) {
      if (b.m === undefined) continue;
      all += b.m;
      allN++;
      const s = speakingAt(sp, b.t);
      if (s >= 0 && s < n) {
        sum[s] += b.m;
        count[s]++;
      }
    }
    if (allN < 10) return;
    const mean = all / allN || 1;
    const total = sum.reduce((a, v) => a + v, 0);
    const totalN = count.reduce((a, v) => a + v, 0);
    for (let s = 0; s < n; s++) {
      const others = totalN - count[s];
      // A few looks in a turn tell nothing.
      if (count[s] < 5 || others < 5) continue;
      const inTurn = sum[s] / count[s];
      const outside = (total - sum[s]) / others;
      scores.push({ f, s, score: (inTurn - outside) / mean });
    }
  });
  scores.sort((a, b) => b.score - a.score);
  for (const { f, s, score } of scores) {
    if (score <= 0 || face[s] >= 0 || taken.has(f)) continue;
    face[s] = f;
    guessed[s] = true;
    taken.add(f);
  }
  return { face, guessed };
}

/** Mouths are compared over this much time either side of a moment, seconds. */
const LISTEN = 1.5;

/** Who says what, by mouth: a stretch of speech and the face that says it. */
export interface Talk {
  start: number;
  end: number;
  face: number;
}

/**
 * Who speaks when, by mouth: at every moment of speech in `words`, the face in view whose mouth moves most over the
 * LISTEN seconds around it, each mouth against its own usual. Faces said to speak nowhere (speaker -1) are left out;
 * a moment no face can be told for is left out too.
 */
export function talkByMouth(faces: Faces, words: Word[]): Talk[] {
  const step = faces.step;
  // Each mouth's movements against its own usual (how far from its mean, in its spreads).
  const z = faces.tracks.map((tr) => {
    const ms = tr.boxes.filter((b) => b.m !== undefined).map((b) => b.m!);
    const mean = ms.reduce((a, v) => a + v, 0) / (ms.length || 1);
    const sd = Math.sqrt(ms.reduce((a, v) => a + (v - mean) ** 2, 0) / (ms.length || 1)) || 1;
    return ms.length < 10 ? null : tr.boxes.map((b) => (b.m === undefined ? null : (b.m - mean) / sd));
  });
  const spoken = words.filter((w) => w.cut !== true);
  const talks: Talk[] = [];
  let wi = 0;
  for (let t = faces.start; t <= faces.end + 1e-9; t += step) {
    while (wi < spoken.length && spoken[wi].end < t - step) wi++;
    const w = spoken[wi];
    if (!w || w.start > t + step) continue;
    let best = -1;
    let bestScore = -Infinity;
    let only = -1;
    let inView = 0;
    faces.tracks.forEach((tr, f) => {
      if (tr.speaker === -1 || !boxAt(tr, t, step)) return;
      inView++;
      only = f;
      const zs = z[f];
      if (!zs) return;
      let n = 0;
      let sum = 0;
      tr.boxes.forEach((b, k) => {
        if (Math.abs(b.t - t) > LISTEN || zs[k] === null) return;
        sum += zs[k]!;
        n++;
      });
      if (n >= 3 && sum / n > bestScore) {
        best = f;
        bestScore = sum / n;
      }
    });
    // Alone in view: theirs, whatever their mouth did.
    if (inView === 1) best = only;
    if (best < 0) continue;
    const last = talks.at(-1);
    if (last && last.face === best && t - last.end < step * 1.5) last.end = t + step;
    else talks.push({ start: t, end: t + step, face: best });
  }
  return talks;
}

/** The face saying something at `t` by `talks`, or -1. */
function talkAt(talks: Talk[], t: number): number {
  let lo = 0;
  let hi = talks.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (talks[mid].end <= t) lo = mid + 1;
    else if (talks[mid].start > t) hi = mid - 1;
    else return talks[mid].face;
  }
  return -1;
}

const centre = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * The crop `crop` moving over start..end of the faces: to whoever speaks, by their voice (`speakerFace` from
 * matchSpeakers) or else by their mouth (`talks` from talkByMouth); else to the face it was on, else to the largest
 * face in view. Faces said to speak nowhere (speaker -1) are not followed.
 */
export function followPath(
  faces: Faces,
  crop: Crop,
  sp: Speakers | null,
  speakerFace: number[] | null,
  talks: Talk[] | null = null,
): Follow {
  const { w, h } = crop;
  const step = faces.step;
  const times: number[] = [];
  for (let t = faces.start; t <= faces.end + 1e-9; t += step) times.push(Math.round(t * 1000) / 1000);
  const boxes = (f: number, t: number) => boxAt(faces.tracks[f], t, step);
  const followed = faces.tracks.map((tr) => tr.speaker !== -1);

  // Whom to frame at each look.
  const target: number[] = [];
  let prev = -1;
  for (const t of times) {
    let f = -1;
    const s = sp ? speakingAt(sp, t) : -1;
    const own = s >= 0 && speakerFace ? (speakerFace[s] ?? -1) : -1;
    const said = own < 0 && talks ? talkAt(talks, t) : -1;
    if (own >= 0 && boxes(own, t)) f = own;
    else if (said >= 0 && boxes(said, t)) f = said;
    else if (prev >= 0 && boxes(prev, t)) f = prev;
    else {
      let best = 0;
      faces.tracks.forEach((_, g) => {
        const b = followed[g] ? boxes(g, t) : null;
        if (b && b.w * b.h > best) {
          best = b.w * b.h;
          f = g;
        }
      });
    }
    target.push(f);
    prev = f;
  }
  // Short shots go to whoever was framed before them (if they are in view then).
  let i = 0;
  let last = -1;
  while (i < target.length) {
    let j = i;
    while (j < target.length && target[j] === target[i]) j++;
    const short = (j - i) * step < MIN_SHOT;
    if (short && last >= 0 && target[i] !== last && times.slice(i, j).every((t) => boxes(last, t))) target.fill(last, i, j);
    else last = target[i];
    i = j;
  }

  // The crop's centre: still while the face stays near it, easing after it when it wanders off; cut at a new shot.
  const keys: FrameKey[] = [];
  const around = Math.round(STEADY / step);
  let cx = crop.x + w / 2;
  let cy = crop.y + h / 2;
  let shotOf = -2;
  times.forEach((t, k) => {
    const f = target[k];
    let cut = false;
    if (f >= 0) {
      // The face's centre, averaged over a moment, so a nod does not move the crop.
      let sx = 0;
      let sy = 0;
      let n = 0;
      for (let u = Math.max(0, k - around); u <= Math.min(times.length - 1, k + around); u++) {
        if (target[u] !== f) continue;
        const b = boxes(f, times[u]);
        if (!b) continue;
        const c = centre(b);
        sx += c.x;
        sy += c.y;
        n++;
      }
      const fx = sx / n;
      // The face's centre goes on the eye line: the crop's centre is that far below it.
      const fy = sy / n + h * (0.5 - EYE_LINE);
      if (f !== shotOf) {
        cut = shotOf !== -2;
        cx = fx;
        cy = fy;
        shotOf = f;
      } else {
        const dx = fx - cx;
        const dy = fy - cy;
        if (Math.abs(dx) > w * DEAD) cx += (dx - Math.sign(dx) * w * DEAD) * EASE;
        if (Math.abs(dy) > h * DEAD) cy += (dy - Math.sign(dy) * h * DEAD) * EASE;
      }
    }
    const x = clamp(cx - w / 2, 0, 1 - w);
    const y = clamp(cy - h / 2, 0, 1 - h);
    const before = keys.at(-1);
    // A cut to where the crop already is is no cut.
    const moved = !before || Math.abs(before.x - x) > 1e-4 || Math.abs(before.y - y) > 1e-4;
    keys.push({ t, x: Math.round(x * 1e4) / 1e4, y: Math.round(y * 1e4) / 1e4, ...(cut && moved && { cut: true }) });
  });
  return { w, h, keys };
}

/** Where the crop is at `t`: between two looks it moves in a straight line, at a cut it jumps. */
export function cropAt(follow: Follow, t: number): { x: number; y: number } {
  const k = follow.keys;
  if (!k.length) return { x: 0, y: 0 };
  if (t <= k[0].t) return k[0];
  let lo = 0;
  let hi = k.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (k[mid].t <= t) lo = mid;
    else hi = mid - 1;
  }
  const a = k[lo];
  const b = k[lo + 1];
  if (!b || b.cut) return a;
  const u = (t - a.t) / (b.t - a.t || 1);
  return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
}

/** How the compositor lays the picture at `t`: the crop where it is then, filling the frame. */
export function placementAt(follow: Follow, t: number): Placement {
  const { x, y } = cropAt(follow, t);
  const whole = { x: 0, y: 0, w: 1, h: 1 };
  return { src: { x, y, w: follow.w, h: follow.h }, dst: whole, cover: whole, backdrop: null };
}
